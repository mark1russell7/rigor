// This script runs one calibration study of the registry, and writes its raw counts and the result of its bar as JSON.
//
//   node scripts/calibration.ts --study u-statistic-interval --seed 1 --out calibration.json
//   node scripts/calibration.ts --study u-statistic-interval --seed smoke --draws 10 --cells "skewed 40/8,sparse 120/108" --out smoke.json
//
// The workflow calibration.yml starts it. A full run is heavy, so it runs in CI, not on a shared computer.
import { writeFileSync } from "node:fs";
import { cpus } from "node:os";
import { benchOptions } from "../packages/bench/src/bench-options.ts";
import { study } from "../packages/statistics/src/calibration/registry.ts";

const read = benchOptions(process.argv.slice(2), {
  command: "node scripts/calibration.ts",
  options: {
    study: { type: "text", required: true, placeholder: "name", text: "The study of the registry." },
    seed: { type: "text", required: true, text: "The seed of the run. Each cell gets its own seed from it." },
    draws: { type: "integer", min: 1, text: "The draws in each cell. The default is the count of the study." },
    cells: { type: "texts", placeholder: "label,label", text: "The labels of the cells. The default is each cell of the study." },
    out: { type: "text", required: true, placeholder: "file", text: "The file of the record." },
  },
});
if (read.tag === "err") throw read.error;
const { study: name, seed, draws, cells, out } = read.value.values;

const started = Date.now();
const record = study(name).run({
  seed,
  ...(draws === undefined ? {} : { draws }),
  ...(cells === undefined ? {} : { cells }),
});
const seconds = (Date.now() - started) / 1000;
const meta = { node: process.version, platform: process.platform, arch: process.arch, cpu: cpus()[0]?.model.trim() ?? "unknown", seconds };
// JSON has no Infinity, so the record writes an infinite result as the string "Infinity".
const minSample = Number.isFinite(record.result.minSample) ? record.result.minSample : "Infinity";
writeFileSync(out, `${JSON.stringify({ ...record, result: { ...record.result, minSample }, meta }, null, 2)}\n`);

console.log(`${record.study}, seed ${record.seed}, ${record.draws} draws in each of ${record.cells.length} cells.`);
for (const step of record.result.steps) {
  const pooled = `${step.hits}/${step.draws}, Wilson ${step.pooled.low.toFixed(4)} to ${step.pooled.high.toFixed(4)}`;
  console.log(`m >= ${step.sample}: ${step.reason} (${step.cells} cells, pooled ${pooled}, rejected: ${step.rejected.join("; ") || "none"})`);
}
const { minSample: mStar, blocking } = record.result;
const verdict = Number.isFinite(mStar) ? `m* is ${mStar}: each m of the grid from ${mStar} up qualifies.` : "m* is Infinity: the largest m of the grid fails.";
console.log(`${verdict} ${blocking === undefined ? "No m fails." : `The largest m that fails is ${blocking}.`}`);
