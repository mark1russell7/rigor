// One child of the bench of the check of a history. It checks seeded histories of one case, and prints one JSON line for
// rigor-bench: the median time of one check in milliseconds, the hash of the verdicts, and the steps for each operation.
//
//   node scripts/bench-history-child.ts --case operations/passes/8/4000 [--seeds 5]
//
// A case is the kind of the history, passes or refused, the count of clients and the count of operations. The runner
// scripts/bench-history.ts starts it in a fresh process for each arm and round.

import { benchOptions } from "../packages/bench/src/bench-options.ts";
import { costOf } from "../packages/chaos/src/history-cost.fixture.ts";
import { median } from "../packages/statistics/src/index.ts";

const read = benchOptions(process.argv.slice(2), {
  command: "node scripts/bench-history-child.ts",
  options: {
    case: { type: "text", required: true, text: "The case, for example operations/passes/8/4000." },
    seeds: { type: "integer", default: 5, min: 1, text: "The seeds of the case." },
  },
});
if (read.tag === "err") throw read.error;
const { values } = read.value;
const [kind, run, clients, length] = values.case.split("/");
if ((kind !== "operations" && kind !== "transactions") || (run !== "passes" && run !== "refused")) throw new Error(`Give a case such as operations/passes/8/4000, not ${JSON.stringify(values.case)}.`);

const check = (seed: string) => costOf(kind, run === "refused", Number(clients), Number(length), seed);
check("bench/warm-up"); // The first check warms the code of the search.
const reads = Array.from({ length: values.seeds }, (_, i) => check(`bench/${i}`));
const results = reads.map(({ result }) => result);
const stepsEach = median(reads.map((read) => read.stepsEach));
console.log(JSON.stringify({ ms: median(reads.map(({ ms }) => ms)), hash: `${results.join(" ")} ${stepsEach}`, results: [...new Set(results)].join(" "), stepsEach }));
