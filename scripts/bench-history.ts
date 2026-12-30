// The bench of the check of a history (historyVerdict and transactionVerdict of rigor-chaos), over the count of clients and the
// length of the history. Each case runs in a fresh process, with the order of the cases turned each round and an A/A pair of the
// first case for the noise floor. Each row has the steps for each operation, which are the same on each computer, the steps that
// the law tells, and the time. Timed runs go to CI, not to a shared computer.
//
//   node scripts/bench-history.ts [--out bench-history.json] [--clients 4,7,10] [--lengths 1000,4000] [--seeds 5] [--rounds 5]

import { writeFileSync } from "node:fs";
import { benchOptions } from "../packages/bench/src/bench-options.ts";
import { benchEnv, freshArms } from "../packages/bench/src/fresh.ts";
import { type CostKind, stepsByLaw } from "../packages/chaos/src/history-cost.fixture.ts";
import { bootstrapMedianRatio, median } from "../packages/statistics/src/index.ts";

const read = benchOptions(process.argv.slice(2), {
  command: "node scripts/bench-history.ts",
  options: {
    out: { type: "text", placeholder: "file", text: "The file of the rows." },
    clients: { type: "integers", default: [4, 7, 10], min: 1, text: "The counts of the clients." },
    lengths: { type: "integers", default: [1000, 4000], min: 1, text: "The counts of the operations of a history." },
    seeds: { type: "integer", default: 5, min: 1, text: "The seeds of each case." },
    rounds: { type: "integer", default: 5, min: 1, text: "The rounds of each case." },
  },
});
if (read.tag === "err") throw read.error;
const { values } = read.value;
const cases = (["operations", "transactions"] satisfies CostKind[]).flatMap((kind) =>
  (["passes", "refused"] as const).flatMap((run) =>
    values.clients.flatMap((clients) => values.lengths.map((length) => ({ id: `${kind}/${run}/${clients}/${length}`, kind, run, clients, length }))),
  ),
);
const first = cases[0];
if (first === undefined) throw new Error("Give 1 or more counts of clients and lengths.");

const run = await freshArms({
  arms: [...cases.map(({ id }) => ({ id, case: id })), { id: "a/a", case: first.id }],
  aa: [first.id, "a/a"],
  command: [process.execPath, "scripts/bench-history-child.ts", "--seeds", String(values.seeds)],
  rounds: values.rounds,
  timeoutMs: 120_000,
});

const tenth = (value: number): number => Math.round(10 * value) / 10;
const timesOf = (arm: string): number[] => run.processes.filter((process) => process.arm === arm).map(({ ms }) => ms);
const rows = cases.map(({ id, kind, run: end, clients, length }) => {
  const extra = run.processes.find((process) => process.arm === id)?.fields?.extra;
  return { kind, run: end, clients, length, results: extra?.["results"], stepsEach: tenth(Number(extra?.["stepsEach"])), law: tenth(stepsByLaw(kind, end === "refused", clients)), ms: tenth(median(timesOf(id))) };
});
const noise = run.rounds > 1 ? bootstrapMedianRatio(timesOf("a/a"), timesOf(first.id), { seed: 1 }) : undefined;

const env = benchEnv();
const lines = [
  `computer: ${JSON.stringify(env)}`,
  `rounds: ${run.rounds}, balanced: ${run.balanced}`,
  ...(noise === undefined ? [] : [`A/A of ${first.id}: ${noise.estimate.toFixed(3)} (95 % interval ${noise.low.toFixed(3)} to ${noise.high.toFixed(3)})`]),
  "",
  `| ${Object.keys(rows[0]!).join(" | ")} |`,
  "|---|---|---|---|---|---|---|---|",
  ...rows.map((row) => `| ${Object.values(row).join(" | ")} |`),
];
console.log(lines.join("\n"));
if (values.out !== undefined) writeFileSync(values.out, `${JSON.stringify({ env, rounds: run.rounds, noise, rows, processes: run.processes }, null, 2)}\n`);
