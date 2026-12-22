/**
 * The performance evidence of a release: each sentence of the release notes that claims speed has a measurement. The record of one
 * claim is `speed-evidence/1`. The gate finds the claims in the text, joins each one to its record, and compares the measured interval with the claim.
 */
import { isRecord } from "@mark1russell7/optional/read";
import { type Gate, type GateCaseOutcome, gateOf } from "./gate.ts";

/** The schema of a record of speed evidence. */
export const SPEED_EVIDENCE_SCHEMA = "speed-evidence/1";

/** The evidence of one speed claim of one release. Each ratio is the new time over the old time, so a smaller ratio is faster. */
export interface SpeedEvidence {
  readonly schema: typeof SPEED_EVIDENCE_SCHEMA;
  /** The package of the release. */
  readonly package: string;
  /** The version of the release. */
  readonly version: string;
  /** The version or the commit of the old code. */
  readonly base: string;
  /** The words of the claim, as the release notes have them. A part of the sentence is sufficient. */
  readonly claim: string;
  /** The largest ratio that the claim permits. The claim "2 times the speed" is 0.5, and the claim "faster" is 1. */
  readonly ratio: number;
  /** The measured ratio and the two ends of its interval. */
  readonly value: number;
  readonly low: number;
  readonly high: number;
  /** The spread of the A/A arm on a log scale: the noise of the same runs. */
  readonly aaSpread: number;
  /** The count of the CI jobs of the measurement. */
  readonly jobs: number;
  /** The CPU models of the jobs. */
  readonly cpus: readonly string[];
  /** The address of the run that holds the records. */
  readonly run: string;
}

const TEXTS = ["package", "version", "base", "claim", "run"] as const;
const RATIOS = ["ratio", "value", "low", "high"] as const;

/**
 * This function reads a record of speed evidence from a parsed JSON value.
 *
 * @throws RangeError when the value is not a record of `speed-evidence/1`
 */
export function readSpeedEvidence(value: unknown): SpeedEvidence {
  const fail = (what: string): never => {
    throw new RangeError(`readSpeedEvidence: ${what}.`);
  };
  if (!isRecord(value)) return fail("the record is not an object");
  if (value["schema"] !== SPEED_EVIDENCE_SCHEMA) return fail(`the schema is not ${SPEED_EVIDENCE_SCHEMA}`);
  for (const name of TEXTS) if (typeof value[name] !== "string" || value[name].trim() === "") return fail(`the field ${name} is not a text`);
  for (const name of RATIOS) if (typeof value[name] !== "number" || !(Number.isFinite(value[name]) && value[name] > 0)) return fail(`the field ${name} is not a number above 0`);
  const { aaSpread, jobs, cpus } = value;
  if (typeof aaSpread !== "number" || !(Number.isFinite(aaSpread) && aaSpread >= 0)) return fail("the field aaSpread is not a number of 0 or more");
  if (typeof jobs !== "number" || !(Number.isSafeInteger(jobs) && jobs >= 1)) return fail("the field jobs is not a whole number of 1 or more");
  if (!Array.isArray(cpus) || cpus.length === 0 || cpus.some((cpu) => typeof cpu !== "string" || cpu === "")) return fail("the field cpus is not a list of names");
  const record = value as unknown as SpeedEvidence;
  if (!(record.low <= record.value && record.value <= record.high)) return fail("the value is out of its interval");
  return record;
}

const SPEED_WORDS = /\b(?:faster|fastest|quicker|speed-?ups?|(?:speeds?|sped) up|less time|as fast|(?:times|twice|half|double) the (?:speed|time))\b|% of the time\b/iu;
const flat = (text: string): string => text.replace(/[*_`]/gu, "").replace(/\s+/gu, " ").trim();

/**
 * This function gives the sentences of a Markdown text that claim speed, in the order of the text. It does not read fenced code.
 * - The words of a claim are, for example, "faster", "speedup", "less time", "as fast" and "twice the speed".
 * - It reads words and not the meaning, so the sentence "this is not faster" is also a claim. Write such a sentence with other words.
 */
export function speedClaims(notes: string): string[] {
  const text = notes.replace(/^(```|~~~)[\s\S]*?^\1.*$/gmu, "\n\n");
  return text
    .split(/(?<=[.!?])\s+|\n\s*\n|\n(?=\s*(?:[-*+|#]|\d+\.)\s?)/u)
    .map((part) => flat(part.replace(/^\s*(?:[-*+]|#+|\d+\.)\s+/u, "")))
    .filter((sentence) => SPEED_WORDS.test(sentence));
}

/** A release and the text of its notes. */
export interface ReleaseNotes {
  readonly package: string;
  readonly version: string;
  readonly notes: string;
}

/** The options of `evidenceGate`. */
export interface EvidenceOptions {
  /** The fewest CI jobs of a measurement. The default is 2, because one job is one machine. */
  readonly minJobs?: number;
  /** The largest A/A spread of a measurement, on a log scale. The default is no cap. */
  readonly noiseCap?: number;
}

/** The verdict of one claim. The field `case` is the sentence. */
export interface EvidenceCase extends GateCaseOutcome {
  /** The record of the claim. It is absent when the claim has no evidence. */
  readonly evidence?: SpeedEvidence;
  readonly reason: string;
}

/** The result of the evidence gate. A text with no claim passes. */
export interface EvidenceGate extends Gate {
  readonly cases: readonly EvidenceCase[];
  /** The records of this release whose claim is not in the notes. They do not change the outcome. */
  readonly unused: readonly SpeedEvidence[];
}

const round = (x: number): number => Math.round(x * 10_000) / 10_000;

/** This function gives the verdict of one record on its claim. */
function verdictOf(e: SpeedEvidence, minJobs: number, noiseCap: number): Pick<EvidenceCase, "outcome" | "reason"> {
  const measured = `The measured ratio is ${round(e.value)} (${round(e.low)} to ${round(e.high)}), and the claim is ${round(e.ratio)} or less`;
  if (e.jobs < minJobs) return { outcome: "cannot decide", reason: `The evidence has ${e.jobs} jobs, and the gate needs ${minJobs}.` };
  if (e.aaSpread > noiseCap) return { outcome: "cannot decide", reason: `The A/A spread is ${round(e.aaSpread)}, and the cap is ${round(noiseCap)}.` };
  if (e.high <= e.ratio) return { outcome: "within", reason: `${measured}.` };
  if (e.low > e.ratio) return { outcome: "beyond", reason: `${measured}. The measurement is against the claim.` };
  return { outcome: "cannot decide", reason: `${measured}. The interval holds the claimed ratio.` };
}

/**
 * This function gives the gate of the speed claims of a release. Each claim of the notes is one case.
 * - A claim is `within` when the whole interval of its evidence is at the claimed ratio or below it.
 * - A claim is `beyond` when the whole interval is above the claimed ratio. The notes then say a thing that is not true.
 * - A claim is `cannot decide` with no evidence, with fewer than `minJobs` jobs, above the noise cap, or when the interval holds the claimed ratio.
 *
 * One sentence can have several records. The worst outcome is then the outcome of the sentence. The gate does not read the evidence of
 * a different version, so old numbers do not support a new release.
 */
export function evidenceGate(release: ReleaseNotes, evidence: readonly SpeedEvidence[], options: EvidenceOptions = {}): EvidenceGate {
  const minJobs = options.minJobs ?? 2;
  const noiseCap = options.noiseCap ?? Number.POSITIVE_INFINITY;
  if (!(Number.isSafeInteger(minJobs) && minJobs >= 1)) throw new RangeError(`evidenceGate: minJobs is a whole number of 1 or more, not ${minJobs}.`);
  if (!(noiseCap > 0)) throw new RangeError(`evidenceGate: noiseCap is a number above 0, not ${noiseCap}.`);
  const own = evidence.filter((e) => e.package === release.package && e.version === release.version);
  const used = new Set<SpeedEvidence>();
  const cases = speedClaims(release.notes).map((sentence): EvidenceCase => {
    const reads = own.flatMap((e) => (sentence.includes(flat(e.claim)) ? [{ evidence: e, ...verdictOf(e, minJobs, noiseCap) }] : []));
    for (const read of reads) used.add(read.evidence);
    const worst = reads.find((r) => r.outcome === "beyond") ?? reads.find((r) => r.outcome === "cannot decide") ?? reads[0];
    return { case: sentence, ...(worst ?? { outcome: "cannot decide", reason: `The claim has no evidence for ${release.package} ${release.version}.` }) };
  });
  const gate: Gate = cases.length === 0 ? { outcome: "pass", reason: "The notes claim no speed.", blocks: [], noRead: [] } : gateOf(cases);
  return { ...gate, cases, unused: own.filter((e) => !used.has(e)) };
}
