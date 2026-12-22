// The peak of the jobs at once in one workflow run, for the workflow runner-pool.yml. The input is the list of the jobs of the
// run from the REST API of GitHub, as JSON on the standard input. The script prints the peak for all the jobs and for each label.
//
//   gh api "repos/OWNER/REPO/actions/runs/ID/jobs?per_page=100" | node scripts/runner-peak.ts

import { readFileSync } from "node:fs";

/** The fields of a job that the peak reads. */
export interface PoolJob {
  readonly name: string;
  readonly labels: readonly string[];
  readonly created_at: string;
  readonly started_at: string;
  readonly completed_at: string;
}

/** The peak of one group of jobs. */
export interface PoolPeak {
  readonly jobs: number;
  /** The largest count of jobs that ran at the same time. */
  readonly peak: number;
  /** The longest wait of a job for its runner, in seconds. */
  readonly longestWait: number;
}

/** This function gives the peak of a list of jobs. A job that ends at the start of a different job does not overlap it. */
export function poolPeak(jobs: readonly PoolJob[]): PoolPeak {
  const events = jobs.flatMap((j) => [[Date.parse(j.started_at), 1], [Date.parse(j.completed_at), -1]] as const);
  events.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  let now = 0;
  let peak = 0;
  for (const [, step] of events) {
    now += step;
    peak = Math.max(peak, now);
  }
  return { jobs: jobs.length, peak, longestWait: Math.max(0, ...jobs.map((j) => (Date.parse(j.started_at) - Date.parse(j.created_at)) / 1000)) };
}

/** This function gives the peak of all the sleep jobs, and of the jobs of each label. */
export function poolPeaks(jobs: readonly PoolJob[]): Record<string, PoolPeak> {
  const sleeps = jobs.filter((j) => j.name.includes("Sleep"));
  const labels = [...new Set(sleeps.map((j) => j.labels.join("+")))].sort();
  return { all: poolPeak(sleeps), ...Object.fromEntries(labels.map((label) => [label, poolPeak(sleeps.filter((j) => j.labels.join("+") === label))])) };
}

if (import.meta.main) {
  const { jobs } = JSON.parse(readFileSync(0, "utf8")) as { readonly jobs: readonly PoolJob[] };
  console.log(JSON.stringify(poolPeaks(jobs), null, 2));
}
