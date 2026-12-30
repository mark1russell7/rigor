// The shared runner of the benches of two arms: a base arm and a new arm, each child in a fresh process, with an A/A pair of the
// base arm for the noise floor. It writes the raw times as JSON, and prints the median ratio with a bootstrap interval and a decision.
// A bench gives its arms and its texts. The benches are bench-canonical.ts and bench-sha256.ts. Timed runs go to CI, not to a shared computer.

import { writeFileSync } from "node:fs";
import { benchOptions } from "../packages/bench/src/bench-options.ts";
import { benchEnv, freshArms } from "../packages/bench/src/fresh.ts";
import { bootstrapMedianRatio } from "../packages/statistics/src/bootstrap.ts";
import { median } from "../packages/statistics/src/describe.ts";

/** An interval of a ratio of two medians. */
export interface RatioInterval {
  readonly low: number;
  readonly high: number;
}

/** The decision of a bench: the new arm is faster or slower than the base arm, or the noise is too large to tell. */
export type ArmDecision = "faster" | "slower" | "none";

/** The facts of a bench of two arms. */
export interface ArmBench {
  /** The script of one child, from the root of the repository. It takes `--case <arm>`. The field `digest` of its line is the hash of all its outputs. */
  readonly child: string;
  /** The name of the base arm. */
  readonly base: string;
  /** The name of the arm that the bench compares with the base arm. */
  readonly next: string;
  /** The work of one child, for the text of the medians. */
  readonly work: string;
  /** The default file of the raw times. */
  readonly out: string;
  /**
   * The highest ratio new / base that the bench permits. The exit is red when the interval of the ratio reaches above it, thus a noisy run is red too.
   * With no value, the bench only reports.
   */
  readonly highest?: number;
}

/** This function reads the interval of new / base against the interval of the A/A pair. Only an interval fully outside the noise is a decision. */
export function armDecision(speed: RatioInterval, noise: RatioInterval): ArmDecision {
  if (speed.high < Math.min(noise.low, 1)) return "faster";
  return speed.low > Math.max(noise.high, 1) ? "slower" : "none";
}

/** This function runs a bench with the options `--rounds` and `--out` of the command line, and it gives the exit code. */
export async function runArmBench(bench: ArmBench, argv: readonly string[]): Promise<number> {
  const { base, next } = bench;
  const read = benchOptions(argv, {
    command: `node ${bench.child.replace("-child", "")}`,
    options: {
      rounds: { type: "integer", default: 12, min: 2, text: "The rounds of each arm." },
      out: { type: "text", default: bench.out, placeholder: "file", text: "The file of the raw times." },
    },
  });
  if (read.tag === "err") throw read.error;
  const { rounds, out } = read.value.values;

  const run = await freshArms({
    arms: [
      { id: base, case: base },
      { id: `${base}-aa`, case: base },
      { id: next, case: next },
    ],
    aa: [base, `${base}-aa`],
    command: [process.execPath, bench.child],
    rounds,
    warmUp: 1,
    timeoutMs: 120_000,
  });
  // The two arms must give the same outputs. The runner of the processes compares the hashes of one arm only.
  const digests = new Set(run.processes.map((p) => p.fields?.extra?.["digest"]));
  if (digests.has(undefined)) throw new Error(`A child of ${bench.child} gave no digest of its outputs.`);
  if (digests.size !== 1) throw new Error(`The arms gave different outputs: ${[...digests].join(", ")}.`);

  const times = (arm: string): number[] => run.processes.filter((p) => p.arm === arm).map((p) => p.ms);
  const [baseMs, aaMs, nextMs] = [times(base), times(`${base}-aa`), times(next)];
  const speed = bootstrapMedianRatio(nextMs, baseMs, { seed: 1 });
  const noise = bootstrapMedianRatio(aaMs, baseMs, { seed: 2 });
  const decision = armDecision(speed, noise);
  const interval = ({ estimate, low, high }: typeof speed): string => `${estimate.toFixed(3)} (95 % interval ${low.toFixed(3)} to ${high.toFixed(3)})`;
  const texts: Record<ArmDecision, string> = {
    faster: `${next} is faster: the interval of the ratio is below the A/A interval`,
    slower: `${next} is slower: the interval of the ratio is above the A/A interval`,
    none: "no decision: the interval of the ratio overlaps the A/A interval",
  };
  const lines = [
    `computer: ${JSON.stringify(benchEnv())}`,
    `rounds: ${run.rounds}, balanced: ${run.balanced}${run.warnings.length > 0 ? `, warnings: ${run.warnings.join("; ")}` : ""}`,
    `outputs: the same in each arm (digest ${String([...digests][0])})`,
    `median ms of ${bench.work}: ${base} ${median(baseMs).toFixed(1)}, ${next} ${median(nextMs).toFixed(1)}`,
    `${next} / ${base}: ${interval(speed)}`,
    `A/A ${base} / ${base}: ${interval(noise)}`,
    `decision: ${texts[decision]}`,
  ];
  const red = bench.highest !== undefined && speed.high > bench.highest;
  if (bench.highest !== undefined) lines.push(`limit: ${red ? "red, the interval of the ratio reaches above" : "the interval of the ratio is not above"} ${bench.highest}`);
  const ms = { [base]: baseMs, [`${base}-aa`]: aaMs, [next]: nextMs };
  // The log also keeps the raw times, because a red step can lose the file.
  console.log([...lines, `raw ms: ${JSON.stringify(ms)}`].join("\n"));
  writeFileSync(out, `${JSON.stringify({ env: benchEnv(), rounds: run.rounds, ms, speed, noise, decision, highest: bench.highest, processes: run.processes }, null, 2)}\n`);
  return red ? 1 : 0;
}
