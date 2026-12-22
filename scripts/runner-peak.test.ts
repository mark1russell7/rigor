import assert from "node:assert/strict";
import { test } from "node:test";
import { type PoolJob, poolPeak, poolPeaks } from "./runner-peak.ts";

const at = (second: number): string => new Date(1_800_000_000_000 + second * 1000).toISOString();
const job = (label: string, start: number, end: number, name = `Sleep (${label})`): PoolJob => ({ name, labels: [label], created_at: at(0), started_at: at(start), completed_at: at(end) });

test("the peak counts the jobs that overlap, and not a job that starts at the end of a different job", () => {
  assert.deepEqual(poolPeak([job("x64", 0, 10), job("x64", 5, 15), job("x64", 10, 20)]), { jobs: 3, peak: 2, longestWait: 10 });
  assert.deepEqual(poolPeak([]), { jobs: 0, peak: 0, longestWait: 0 });
});

test("two labels that share one pool show their sum in the peak of all the jobs", () => {
  const peaks = poolPeaks([job("arm64", 0, 10), job("arm64", 0, 10), job("x64", 0, 10), job("x64", 10, 20), job("x64", 0, 90, "Plan")]);
  assert.equal(peaks["all"]!.peak, 3);
  assert.equal(peaks["arm64"]!.peak, 2);
  assert.equal(peaks["x64"]!.peak, 1);
  assert.equal(peaks["all"]!.jobs, 4);
});
