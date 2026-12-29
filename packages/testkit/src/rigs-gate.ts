/**
 * The gate probe of a rig map. A rig with `gated: true` claims that a break of its cells fails a check. The claim holds
 * only when a pull request that changes the code of the rig starts a job of its gate. This module reads the workflows
 * of the repository of a gated rig as data. It gives a problem for each path of the rig that no gate job reaches.
 * The workflows come from the reader `parseWorkflow` of `@mark1russell7/conventions`, or from any reader with the same
 * fields. The module imports no module of Node.js.
 */

import { matchesGlob } from "@mark1russell7/files/glob";

/**
 * The fields of a rig that the gate probe reads. A `Rig` of the module `rigs.ts` has them. The module does not import
 * `rigs.ts`, because `rigs.ts` exports this module, and the two modules must not make an import cycle.
 */
export interface GateRig {
  readonly id: string;
  /** The state of the rig. Only a rig with the state `built` has a gate to examine. */
  readonly state: string;
  readonly gated: boolean;
  /** The places where the rig runs. An entry `ci:<file>` names a workflow of its gate. */
  readonly runs?: readonly string[];
  /** The code paths of the rig, separated by commas. */
  readonly path?: string;
}

/** One step of a job, as the gate probe reads it. */
export interface GateStep {
  /** The action of the step, for example `actions/checkout@v4`, or an empty text for a step with `run`. */
  readonly uses: string;
  /** The inputs of the step. */
  readonly with: Readonly<Record<string, string>>;
}

/** One job of a workflow, as the gate probe reads it. */
export interface GateJob {
  readonly id: string;
  /** The condition of the job, or an empty text. */
  readonly if: string;
  /** The workflow that the job calls, for example `./.github/workflows/lab.yml`, or an empty text. */
  readonly uses: string;
  readonly steps: readonly GateStep[];
  /** The jobs that this job waits for (`needs`). GitHub skips the job when it skips one of them. With no value, the job waits for none. */
  readonly needs?: readonly string[];
}

/** The path filters of one event of `on`. */
export interface GateFilters {
  readonly paths?: readonly string[];
  readonly "paths-ignore"?: readonly string[];
}

/** One workflow of a repository, as the gate probe reads it. The type is a part of `ParsedWorkflow` of conventions. */
export interface GateWorkflow {
  /** The file name in `.github/workflows`, for example `kind.yml`. */
  readonly file: string;
  /** The events of `on`. */
  readonly triggers: readonly string[];
  /** The filters of each event that has one. */
  readonly filters: Readonly<Record<string, GateFilters>>;
  readonly jobs: readonly GateJob[];
}

/** The options of `gateProblems`. */
export interface GateOptions {
  /**
   * This function tells if a job with a condition can start on an event. Give `mayRun` of conventions. The default
   * gives `true` for each condition, so a job with a condition that excludes the event counts as a gate job.
   */
  readonly mayRun?: (condition: string, event: string) => boolean;
}

/** The events of a pull request. A gate job starts on one of them. */
export const GATE_EVENTS: readonly string[] = ["pull_request", "pull_request_target"];

const CALL_PREFIX = "./.github/workflows/";

/** This function tells if a step is the action `changes` of the template: the step that tells if the gate jobs start. */
const isChanges = (step: GateStep): boolean => /(^|\/)\.github\/actions\/changes(@|$)/.test(step.uses);

/** This function gives the jobs whose outputs a condition reads, for example `changes` of `needs.changes.outputs.match == 'true'`. */
const readJobs = (condition: string): string[] => [...condition.matchAll(/\bneeds\.([\w-]+)\.outputs\b/g)].map((found) => found[1] ?? "");

/**
 * This function tells if the actions `changes` that gate a job pass a file. The actions are the steps of the job itself and
 * of each job whose outputs its condition reads. One action that passes is sufficient, and so is a job with no such action.
 */
function passesChanges(job: GateJob, jobs: readonly GateJob[], file: string): boolean {
  const read = new Set([job.id, ...readJobs(job.if)]);
  const gates = jobs.filter((one) => read.has(one.id)).flatMap((one) => one.steps.filter(isChanges));
  return gates.length === 0 || gates.some((step) => passesPathFilter(file, patternLines(step.with["paths"] ?? "**"), patternLines(step.with["paths-ignore"])));
}

/**
 * This function gives the jobs of a workflow that start for a change of a file. A job starts when its condition can hold,
 * its actions `changes` pass the file and each job that it waits for starts. A job with `!cancelled()` in its condition also
 * runs after a skipped job, but then it only reports the results of other jobs. So it follows the same rule.
 */
function startedJobs(jobs: readonly GateJob[], file: string, holds: (condition: string) => boolean): GateJob[] {
  const byId = new Map(jobs.map((job) => [job.id, job]));
  const known = new Map<string, boolean>();
  const starts = (job: GateJob): boolean => {
    const before = known.get(job.id);
    if (before !== undefined) return before;
    // A cycle of `needs` is not a correct workflow. No job of it starts.
    known.set(job.id, false);
    const answer = holds(job.if) && passesChanges(job, jobs, file)
      && (job.needs ?? []).every((id) => { const need = byId.get(id); return need === undefined || need.steps.some(isChanges) || starts(need); });
    known.set(job.id, answer);
    return answer;
  };
  return jobs.filter(starts);
}

/** This function gives the patterns of a multi-line input, one on each line, with no empty line. */
const patternLines = (value: string | undefined): string[] => (value ?? "").split(/\r?\n/).map((line) => line.trim()).filter((line) => line !== "");

/**
 * This function tells if a file passes a path filter, with the meaning of `on.pull_request.paths` and `paths-ignore`.
 * The last pattern that matches the file decides. A pattern that starts with `!` takes a file out again.
 */
export function passesPathFilter(file: string, paths: readonly string[] | undefined, ignore: readonly string[] | undefined): boolean {
  const decide = (patterns: readonly string[]): boolean => {
    let found = false;
    for (const pattern of patterns) {
      const negative = pattern.startsWith("!");
      if (matchesGlob(file, negative ? pattern.slice(1) : pattern)) found = !negative;
    }
    return found;
  };
  if (paths !== undefined && !decide(paths)) return false;
  return ignore === undefined || !decide(ignore);
}

/** This function gives the workflow files of the gate of a rig: each entry `ci:<file>` of `runs`, with the text after a space removed. */
export function gateFiles(rig: GateRig): string[] {
  return (rig.runs ?? []).filter((place) => place.startsWith("ci:")).map((place) => place.slice(3).split(/\s/)[0] ?? "").filter((file) => file !== "");
}

/** This function gives the code paths of a rig: the parts of `path`, separated by commas. */
export function rigPaths(rig: GateRig): string[] {
  return (rig.path ?? "").split(",").map((path) => path.trim()).filter((path) => path !== "");
}

/**
 * This function gives the workflow files that start a job with work for a pull request that changes `file`. A job with
 * work is a job with a step other than the action `changes`, or a call of a workflow of another repository. The search
 * starts at each workflow with a pull request event whose filter passes the file. It follows each call of a local
 * workflow. The action `changes` gates its own job and each job whose condition reads an output of that job. It also gates
 * each job that waits for a gated job. It gates no other job of the workflow.
 */
export function workflowsStartedBy(file: string, workflows: readonly GateWorkflow[], options: GateOptions = {}): Set<string> {
  const mayRun = options.mayRun ?? ((): boolean => true);
  const byFile = new Map(workflows.map((workflow) => [workflow.file, workflow]));
  const started = new Set<string>();
  const seen = new Set<string>();
  const walk = (workflow: GateWorkflow, event: string): void => {
    const key = `${workflow.file} ${event}`;
    if (seen.has(key)) return;
    seen.add(key);
    for (const job of startedJobs(workflow.jobs, file, (condition) => mayRun(condition, event))) {
      if (job.uses.startsWith(CALL_PREFIX)) {
        const called = byFile.get(job.uses.slice(CALL_PREFIX.length));
        if (called !== undefined) walk(called, event);
      } else if (job.uses !== "" || job.steps.some((step) => !isChanges(step))) {
        started.add(workflow.file);
      }
    }
  };
  for (const workflow of workflows) {
    for (const event of GATE_EVENTS) {
      if (!workflow.triggers.includes(event)) continue;
      const filter = workflow.filters[event];
      if (filter !== undefined && !passesPathFilter(file, filter.paths, filter["paths-ignore"])) continue;
      walk(workflow, event);
    }
  }
  return started;
}

/**
 * This function gives the problems of the gate of a rig, from the workflows of its repository. A rig that is not built
 * or has no gate gives none. A gated rig must name the workflow files of its gate in `runs` as `ci:<file>`, and each
 * file must exist. A pull request that changes a path of the rig must start a job of a named workflow. The probe tries
 * the path itself and a file `index.ts` in it, thus a pattern for a folder or for its files matches.
 */
export function gateProblems(rig: GateRig, workflows: readonly GateWorkflow[], options: GateOptions = {}): string[] {
  if (rig.state !== "built" || !rig.gated) return [];
  const problems: string[] = [];
  const files = gateFiles(rig);
  if (files.length === 0) return [`The gated rig "${rig.id}" names no workflow of its gate. Write "ci:<file>" in its runs.`];
  const known = new Set(workflows.map((workflow) => workflow.file));
  for (const file of files) if (!known.has(file)) problems.push(`The gated rig "${rig.id}" names ci:${file}, and its repository has no workflow .github/workflows/${file}.`);
  const paths = rigPaths(rig);
  if (paths.length === 0) problems.push(`The gated rig "${rig.id}" has no path, so no change of its code is known to start its gate.`);
  for (const path of paths) {
    const reached = [path, `${path}/index.ts`].some((file) => {
      const started = workflowsStartedBy(file, workflows, options);
      return files.some((one) => started.has(one));
    });
    if (!reached) problems.push(`A pull request that changes ${path} starts no job of ${files.join(", ")}, the gate of the rig "${rig.id}". Add the path to the gate, or set gated to false.`);
  }
  return problems;
}
