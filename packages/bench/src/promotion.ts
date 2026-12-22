/**
 * The promotion test: the decision that a candidate replaces the default. It is the code of `docs/WIN-TEST.md`. The candidate and the
 * default run on each input of one corpus, so each measure gives one pair of values for each input.
 *
 * Each line of the test has its own outcome. The candidate promotes only when each line is `within`. A line with no facts is
 * `cannot decide`, so a test that did not run does not promote a candidate.
 */
import { type BootstrapOptions, type Interval, bootstrapMedian, holm, median, signTest } from "@mark1russell7/rigor-statistics";
import { type Gate, type GateCaseOutcome, gateOf } from "./gate.ts";
import type { LimitVerdict } from "./limit.ts";
import type { TimeVerdict } from "./verdict.ts";

/** The values of one measure on one input. */
export interface PromotionRow {
  readonly measure: string;
  /** The name of the input. */
  readonly key: string;
  /** The value of the current default. It is a finite number of 0 or more. */
  readonly base: number;
  /** The value of the candidate. It is a finite number of 0 or more. */
  readonly candidate: number;
}

/** A measure and the direction of a better value. */
export interface PromotionMeasure {
  readonly measure: string;
  /** The default is `lower`. */
  readonly better?: "lower" | "higher";
}

/** The rules of a promotion. A change of a value is a measured decision. */
export interface PromotionRules {
  /** The hard counts, for example overlaps. On each input, the candidate is at most the default. */
  readonly hard: readonly string[];
  /** The guard measures: the candidate does not become worse in the median or in the tail. Add each stability measure here. */
  readonly guards: readonly PromotionMeasure[];
  /** The win measures that the record of the candidate names before the test. One of them needs the gain. */
  readonly wins: readonly PromotionMeasure[];
  /** The largest median loss of a guard measure, as a share. The value 0.02 is 2%. */
  readonly medianWorse: number;
  /** The loss of one input that counts for the tail, as a share. */
  readonly tailWorse: number;
  /** The largest share of the inputs with a loss above `tailWorse`. */
  readonly tailShare: number;
  /** The smallest median gain of a win measure, as a share, above 0 and below 1. */
  readonly gainMin: number;
  /** The level of the sign test and of the interval of the gain. The default is 0.05. */
  readonly alpha?: number;
}

/** The facts of a promotion. A fact that is not there gives a line with `cannot decide`. */
export interface PromotionFacts {
  readonly rows: readonly PromotionRow[];
  /** The result of `determinismGate` over the outputs of the candidate. */
  readonly determinism?: Pick<Gate, "outcome" | "reason">;
  /** The pooled time verdict of the candidate. */
  readonly time?: Pick<TimeVerdict, "outcome" | "reason">;
  /** The time tail from `limitVerdict`, or `"no large input"` when no input is above the time floor. */
  readonly timeTail?: Pick<LimitVerdict, "outcome" | "reason"> | "no large input";
}

/** One line of a promotion test. The field `case` is the name of the test and its measure. */
export interface PromotionLine extends GateCaseOutcome {
  readonly test: "hard" | "determinism" | "median" | "tail" | "gain" | "time" | "time tail";
  readonly reason: string;
}

/** The read of one win measure. */
export interface PromotionGain {
  readonly measure: string;
  /** The median ratio of the candidate, where a value below 1 is better for each direction. */
  readonly ratio: number;
  /** The bootstrap interval of the median ratio. */
  readonly interval: Interval;
  readonly wins: number;
  readonly losses: number;
  /** The p of the one-sided sign test after the Holm correction over the win measures. */
  readonly p: number;
  readonly passes: boolean;
}

/** The result of a promotion test. */
export interface PromotionTest extends Gate {
  /** `promote` when each line is `within`, `keep` when a line is `beyond`, and else `cannot decide`. */
  readonly decision: "promote" | "keep" | "cannot decide";
  readonly inputs: number;
  readonly lines: readonly PromotionLine[];
  readonly gains: readonly PromotionGain[];
}

const shareText = (x: number): string => `${Math.round(x * 1000) / 10}%`;
const LARGEST_RATIO = 1e300;
const round = (x: number): number => Math.round(x * 10_000) / 10_000;

/** This function gives the ratio of a pair, where a value below 1 is better. Two values of 0 give 1. A ratio to 0 has no end, so it is a large finite value. */
function ratioOf(row: PromotionRow, better: PromotionMeasure["better"]): number {
  const [top, bottom] = better === "higher" ? [row.base, row.candidate] : [row.candidate, row.base];
  if (top === bottom) return 1;
  return Math.min(top / bottom, LARGEST_RATIO);
}

function checkRules(rules: PromotionRules): void {
  const finite = (name: "medianWorse" | "tailWorse"): void => {
    if (!(Number.isFinite(rules[name]) && rules[name] >= 0)) throw new RangeError(`promotionTest: ${name} is a finite number of 0 or more, not ${rules[name]}.`);
  };
  finite("medianWorse");
  finite("tailWorse");
  if (!(rules.tailShare >= 0 && rules.tailShare < 1)) throw new RangeError(`promotionTest: tailShare is 0 or more and below 1, not ${rules.tailShare}.`);
  if (!(rules.gainMin > 0 && rules.gainMin < 1)) throw new RangeError(`promotionTest: gainMin is a number between 0 and 1, not ${rules.gainMin}.`);
  if (rules.wins.length === 0) throw new RangeError("promotionTest: the rules name no win measure.");
  if (rules.alpha !== undefined && !(rules.alpha > 0 && rules.alpha < 1)) throw new RangeError(`promotionTest: alpha is a number between 0 and 1, not ${rules.alpha}.`);
}

/** This function groups the rows by measure. It refuses a bad value and two rows of one input. */
function rowsOf(rows: readonly PromotionRow[]): Map<string, Map<string, PromotionRow>> {
  const out = new Map<string, Map<string, PromotionRow>>();
  for (const row of rows) {
    const where = `${JSON.stringify(row.measure)} on ${JSON.stringify(row.key)}`;
    for (const value of [row.base, row.candidate]) if (!(Number.isFinite(value) && value >= 0)) throw new RangeError(`promotionTest: each value of ${where} is a finite number of 0 or more, not ${value}.`);
    const own = out.get(row.measure) ?? new Map<string, PromotionRow>();
    if (own.has(row.key)) throw new RangeError(`promotionTest: ${where} comes twice.`);
    own.set(row.key, row);
    out.set(row.measure, own);
  }
  return out;
}

/**
 * This function decides if a candidate replaces the default.
 * - Hard: on each input, each hard count of the candidate is at most the count of the default.
 * - Determinism: the gate of the outputs of the candidate passes.
 * - Median and tail: no guard measure becomes worse than the rules permit.
 * - Gain: one win measure has a median ratio of `1 - gainMin` or better. Its sign test and its bootstrap interval also show the gain.
 *   The Holm correction covers the win measures, so more win measures do not make a false gain more likely.
 * - Time: the time verdict is `faster` or `same`, and the time tail is `within`.
 *
 * Each measure of the rules needs a row for each input of the corpus. An input with no value gives `cannot decide`.
 *
 * @param facts - The values of the default and of the candidate, and the results of the other gates
 * @param bootstrap - The options of the interval of the gain, for example its seed
 */
export function promotionTest(facts: PromotionFacts, rules: PromotionRules, bootstrap: Omit<BootstrapOptions, "level"> = {}): PromotionTest {
  checkRules(rules);
  const alpha = rules.alpha ?? 0.05;
  const rows = rowsOf(facts.rows);
  const keys = new Set(facts.rows.map((row) => row.key));
  const lines: PromotionLine[] = [];
  const add = (test: PromotionLine["test"], measure: string | undefined, outcome: PromotionLine["outcome"], reason: string): void => {
    lines.push({ test, case: measure === undefined ? test : `${test}: ${measure}`, outcome, reason });
  };
  /** This function gives the rows of a measure, or the reason that they are not complete. */
  const complete = (measure: string): readonly PromotionRow[] | string => {
    const own = rows.get(measure);
    if (own === undefined) return `The measure ${JSON.stringify(measure)} has no values.`;
    const missing = [...keys].filter((key) => !own.has(key));
    return missing.length === 0 ? [...own.values()] : `The measure ${JSON.stringify(measure)} has no value on ${missing.length} of ${keys.size} inputs. The first is ${JSON.stringify(missing[0])}.`;
  };
  for (const measure of rules.hard) {
    const own = complete(measure);
    if (typeof own === "string") {
      add("hard", measure, "cannot decide", own);
      continue;
    }
    const worse = own.filter((row) => row.candidate > row.base);
    if (worse.length === 0) add("hard", measure, "within", `The candidate has at most the count of the default on each of the ${own.length} inputs.`);
    else add("hard", measure, "beyond", `The candidate has a larger count on ${worse.length} of ${own.length} inputs. The first is ${JSON.stringify(worse[0]!.key)}: ${worse[0]!.candidate} against ${worse[0]!.base}.`);
  }
  if (facts.determinism === undefined) add("determinism", undefined, "cannot decide", "The candidate has no determinism gate.");
  else add("determinism", undefined, ({ pass: "within", block: "beyond", "no read": "cannot decide" } as const)[facts.determinism.outcome], facts.determinism.reason);
  for (const { measure, better } of rules.guards) {
    const own = complete(measure);
    if (typeof own === "string") {
      add("median", measure, "cannot decide", own);
      add("tail", measure, "cannot decide", own);
      continue;
    }
    const ratios = own.map((row) => ratioOf(row, better));
    const centre = median(ratios);
    add("median", measure, centre <= 1 + rules.medianWorse ? "within" : "beyond", `The median ratio is ${round(centre)}, and the limit is ${round(1 + rules.medianWorse)}.`);
    const far = ratios.filter((ratio) => ratio > 1 + rules.tailWorse).length;
    add("tail", measure, far <= rules.tailShare * ratios.length ? "within" : "beyond", `${far} of ${ratios.length} inputs are worse by more than ${shareText(rules.tailWorse)}, and the limit is ${shareText(rules.tailShare)} of the inputs.`);
  }
  const wins = rules.wins.map(({ measure, better }) => ({ measure, better, own: complete(measure) }));
  const read = wins.flatMap(({ measure, better, own }) => {
    if (typeof own === "string") return [];
    const ratios = own.map((row) => ratioOf(row, better));
    const interval = bootstrapMedian(ratios, { ...bootstrap, level: 1 - alpha });
    const won = ratios.filter((ratio) => ratio < 1).length;
    const worse = ratios.filter((ratio) => ratio > 1).length;
    return [{ measure, ratio: median(ratios), interval, wins: won, losses: worse, raw: signTest(won, worse) }];
  });
  // A win measure with no complete read keeps its place in the family.
  const corrected = holm([...read.map((r) => r.raw), ...wins.slice(read.length).map(() => 1)], alpha);
  const gains = read.map(({ raw: _raw, ...r }, i): PromotionGain => ({
    ...r,
    p: corrected[i]!.adjusted,
    passes: r.ratio <= 1 - rules.gainMin && r.interval.high < 1 && corrected[i]!.reject,
  }));
  const passed = gains.find((gain) => gain.passes);
  const gainText = (g: PromotionGain): string => `${JSON.stringify(g.measure)} has the median ratio ${round(g.ratio)} (${round(g.interval.low)} to ${round(g.interval.high)}), ${g.wins} better and ${g.losses} worse inputs, p ${g.p.toPrecision(2)}`;
  const broken = wins.flatMap(({ own }) => (typeof own === "string" ? [own] : []));
  if (passed !== undefined) add("gain", undefined, "within", `The win measure ${gainText(passed)}. The rule is a ratio of ${round(1 - rules.gainMin)} or better.`);
  else if (broken.length > 0) add("gain", undefined, "cannot decide", broken[0]!);
  else add("gain", undefined, "beyond", `No win measure shows a gain of ${shareText(rules.gainMin)}: ${gains.map(gainText).join(", and ")}.`);
  if (facts.time === undefined) add("time", undefined, "cannot decide", "The candidate has no time verdict.");
  else add("time", undefined, ({ faster: "within", same: "within", slower: "beyond", "cannot decide": "cannot decide" } as const)[facts.time.outcome], facts.time.reason);
  if (facts.timeTail === undefined) add("time tail", undefined, "cannot decide", "The candidate has no time tail.");
  else if (facts.timeTail === "no large input") add("time tail", undefined, "within", "The tail is not measured, because no input is above the time floor.");
  else add("time tail", undefined, facts.timeTail.outcome, facts.timeTail.reason);
  const gate = gateOf(lines);
  return { ...gate, decision: ({ pass: "promote", block: "keep", "no read": "cannot decide" } as const)[gate.outcome], inputs: keys.size, lines, gains };
}

/** This function gives one line of a promotion test: the outcome, the test and the reason. */
export function promotionLineText(line: PromotionLine): string {
  return `${line.outcome} ${line.case}: ${line.reason}`;
}
