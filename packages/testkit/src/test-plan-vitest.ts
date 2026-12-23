/**
 * The sequencer of vitest for a test plan. With `vitest run --shard=2/8`, vitest gives the job the files of the second job
 * of `planTests`. Its own split uses the hash of each path. This entry imports `vitest/node`, so a config file loads it.
 */
import { BaseSequencer, type TestSequencerConstructor, type TestSpecification } from "vitest/node";
import { pathFromRoot } from "./test-inputs.ts";
import { type PlannedTest, planTests, type TestPlanOptions } from "./test-plan.ts";

/** The options of the sequencer */
export interface PlanSequencerOptions extends Pick<TestPlanOptions, "workers" | "setupSeconds" | "unknownSeconds"> {
  /** The root of the repository. The path of each test file starts there. */
  readonly root: string;
  /** This function gives the facts of one test file, by its path from the root with the separator `/`. */
  readonly factsOf: (path: string) => Omit<PlannedTest, "id">;
}

/**
 * This function makes the sequencer for `test.sequence.sequencer` of a vitest config.
 *
 * - A file of two projects stays in one job, with each of its projects.
 * - In a job, the files of one project stay together, and the project with the slowest file is first. The option
 *   `groupOrder` of a project stays more important.
 * - A run with no shard keeps the order of vitest.
 */
export function planSequencer(options: PlanSequencerOptions): TestSequencerConstructor {
  const { root, factsOf, ...plan } = options;
  return class PlanSequencer extends BaseSequencer {
    override async shard(files: TestSpecification[]): Promise<TestSpecification[]> {
      const { index, count } = this.ctx.config.shard!;
      const byPath = new Map<string, TestSpecification[]>();
      for (const file of files) {
        // A file outside of the root keeps its absolute path as its name
        const path = pathFromRoot(root, file.moduleId) ?? file.moduleId;
        byPath.set(path, [...(byPath.get(path) ?? []), file]);
      }
      const tests = [...byPath.keys()].map((id): PlannedTest => ({ ...factsOf(id), id }));
      return planTests(tests, { ...plan, jobs: count }).jobs[index - 1]!.tests.flatMap((id) => byPath.get(id)!);
    }

    override async sort(files: TestSpecification[]): Promise<TestSpecification[]> {
      if (!this.ctx.config.shard) return super.sort(files);
      const projects = [...new Set(files.map((file) => file.project))];
      const orderOf = (file: TestSpecification): number => file.project.config.sequence.groupOrder;
      return [...files].sort((a, b) => orderOf(a) - orderOf(b) || projects.indexOf(a.project) - projects.indexOf(b.project));
    }
  };
}
