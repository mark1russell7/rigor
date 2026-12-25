/**
 * The entry `@mark1russell7/rigor-mutation/node-test`: a stand-in of `node:test` on Vitest.
 *
 * Stryker starts the tests with Vitest. A suite on `node:test` then has no tests for it, so it detects no mutant. An alias in the
 * Vitest config of the lane gives this stand-in to the same test files. So no file has a second copy for Vitest:
 *
 * ```ts no-run
 * export default defineConfig({ resolve: { alias: { "node:test": "@mark1russell7/rigor-mutation/node-test" } } });
 * ```
 *
 * The stand-in follows the rules of `node:test` where Vitest differs:
 *
 * - `t.skip()` marks the test, and the function goes on to its end. An error after the mark does not fail the test.
 * - A hook can give a value. Vitest calls a function that `beforeAll` or `beforeEach` gives, and `node:test` does not.
 * - A subtest that fails does not stop the next subtest. The test fails at its end. Two subtests do not run at one time.
 *
 * Two rules differ. A test with the option `todo` does not run. The time limit of a test with no `timeout` is the limit of the Vitest config.
 */
import type { MockTracker } from "node:test";
import { type TestContext, afterAll, afterEach as vitestAfterEach, beforeAll, beforeEach as vitestBeforeEach, describe as vitestDescribe, test as vitestTest } from "vitest";

/** The options of a test or a suite. The stand-in ignores the other options of `node:test`. */
export interface NodeTestOptions {
  readonly skip?: boolean | string | undefined;
  readonly todo?: boolean | string | undefined;
  readonly only?: boolean | undefined;
  /** The time limit in ms. */
  readonly timeout?: number | undefined;
  readonly concurrency?: number | boolean | null | undefined;
  readonly signal?: AbortSignal | undefined;
}

/** The end of a test or a hook with a callback. An error fails the test. */
export type NodeTestDone = (error?: unknown) => void;

/** The function of a test. With two parameters, it ends at the call of `done`. */
export type NodeTestFn = (t: NodeTestContext, done: NodeTestDone) => unknown;

/** The function of a hook. With two parameters, it ends at the call of `done`. */
export type NodeHookFn = (t: unknown, done: NodeTestDone) => unknown;

/** The context of a test, with the parts of the context of `node:test` that a test in one process uses. */
export interface NodeTestContext {
  readonly name: string;
  readonly signal: AbortSignal;
  /** The mocks of this test. The end of the test puts back what they replaced. */
  readonly mock: MockTracker;
  /** This method marks the test as skipped. The function goes on. */
  skip(message?: string): void;
  /** This method marks the test as not done. The function goes on. */
  todo(message?: string): void;
  /** This method does nothing, because Vitest has no diagnostic lines. */
  diagnostic(message: string): void;
  /** This method adds work for the end of the test, also after a failure. */
  after(fn: NodeHookFn): void;
  /** This method adds work before each later subtest. */
  beforeEach(fn: NodeHookFn): void;
  /** This method adds work after each later subtest. */
  afterEach(fn: NodeHookFn): void;
  /** This method runs a subtest. Its promise does not reject: a failed subtest fails the test at its end. */
  test(name: string, options: NodeTestOptions, fn: NodeTestFn): Promise<void>;
  test(name: string, fn: NodeTestFn): Promise<void>;
  test(fn: NodeTestFn): Promise<void>;
}

/** The arguments of a test or a suite. Each part can be absent, as in `node:test`. */
type Args<F> = readonly [(string | NodeTestOptions | F)?, (NodeTestOptions | F)?, F?];

/** A function that adds a test or a suite. */
export interface NodeTestAdd<F> {
  (name: string, options: NodeTestOptions, fn?: F): Promise<void>;
  (name: string, fn?: F): Promise<void>;
  (options: NodeTestOptions, fn?: F): Promise<void>;
  (fn: F): Promise<void>;
}

/** `test` or `describe` with its short forms. */
export interface NodeTestApi<F> extends NodeTestAdd<F> {
  readonly skip: NodeTestAdd<F>;
  readonly todo: NodeTestAdd<F>;
  readonly only: NodeTestAdd<F>;
}

/** The function of a suite. */
export type NodeSuiteFn = (suite: { readonly name: string }) => unknown;

interface Parsed<F> {
  readonly name: string;
  readonly options: NodeTestOptions;
  readonly fn: F | undefined;
}

/** This function reads the arguments of a test: a name, options and a function, each of them optional. */
function parse<F extends (...args: never[]) => unknown>(args: Args<F>): Parsed<F> {
  const fn = args.find((arg): arg is F => typeof arg === "function");
  const named = args.find((arg) => typeof arg === "string");
  const options = args.find((arg): arg is NodeTestOptions => typeof arg === "object" && arg !== null) ?? {};
  return { name: named !== undefined && named !== "" ? named : fn?.name || "<anonymous>", options, fn };
}

const isSet = (mark: boolean | string | undefined): boolean => mark !== undefined && mark !== false;

/** This function calls the function of a test or a hook, and waits for its end. It gives no value to Vitest. */
async function call<T>(fn: (t: T, done: NodeTestDone) => unknown, t: T): Promise<void> {
  if (fn.length < 2) {
    await fn(t, () => undefined);
    return;
  }
  await new Promise<void>((resolve, reject) => {
    fn(t, (error) => (error === undefined || error === null ? resolve() : reject(error)));
  });
}

// The alias of the lane gives this module for `node:test`, so an import of `node:test` here would be a cycle.
const real = process.getBuiltinModule("node:test");
/** The mocks of the file. They are the mocks of `node:test` itself. */
export const mock: MockTracker = real.mock;
const newTracker = (): MockTracker => new (real.mock.constructor as new () => MockTracker)();

/** This function runs the function of one test with its context, its subtests and its last work. The result tells if the test marked a skip. */
async function runTest(name: string, fn: NodeTestFn, signal: AbortSignal): Promise<{ readonly skipped: boolean; readonly why: string | undefined }> {
  const mocks = newTracker();
  const last: NodeHookFn[] = [];
  const before: NodeHookFn[] = [];
  const each: NodeHookFn[] = [];
  const faults: unknown[] = [];
  let skipped = false;
  let why: string | undefined;
  let queue: Promise<void> = Promise.resolve();
  const mark = (message?: string): void => {
    skipped = true;
    why = message;
  };
  const subtest = async ({ name: inner, options, fn: work }: Parsed<NodeTestFn>): Promise<void> => {
    if (work === undefined || isSet(options.skip) || isSet(options.todo)) return;
    try {
      for (const hook of before) await call(hook, t);
      try {
        await runTest(inner, work, signal);
      } finally {
        for (const hook of each) await call(hook, t);
      }
    } catch (error) {
      faults.push(new Error(`the subtest "${inner}" failed: ${error instanceof Error ? error.message : String(error)}`, { cause: error }));
    }
  };
  const t: NodeTestContext = {
    name,
    signal,
    mock: mocks,
    skip: mark,
    todo: mark,
    diagnostic: () => undefined,
    after: (hook) => void last.push(hook),
    beforeEach: (hook) => void before.push(hook),
    afterEach: (hook) => void each.push(hook),
    test(...args: Args<NodeTestFn>) {
      queue = queue.then(() => subtest(parse(args)));
      return queue;
    },
  };
  const step = async (work: () => unknown): Promise<void> => {
    try {
      await work();
    } catch (error) {
      faults.push(error);
    }
  };
  await step(() => call(fn, t));
  // A subtest can start a subtest of the same test, so the wait ends only when the queue does not change.
  for (let seen: Promise<void> | undefined; seen !== queue; ) {
    seen = queue;
    await seen;
  }
  for (const hook of last) await step(() => call(hook, t));
  mocks.reset();
  // A test with a skip mark does not fail in node:test, also when its function throws.
  if (skipped) return { skipped, why };
  if (faults.length === 1) throw faults[0];
  if (faults.length > 1) throw new AggregateError(faults, `${String(faults.length)} parts of the test failed: ${faults.map((fault) => (fault instanceof Error ? fault.message : String(fault))).join("; ")}`);
  return { skipped, why };
}

type Mode = "skip" | "todo" | "only" | undefined;
const modeOf = (options: NodeTestOptions, form: Mode): Mode => form ?? (isSet(options.skip) ? "skip" : isSet(options.todo) ? "todo" : options.only === true ? "only" : undefined);
const limitOf = ({ timeout }: NodeTestOptions): { timeout?: number } => (timeout === undefined ? {} : { timeout });

const addTest =
  (form: Mode): NodeTestAdd<NodeTestFn> =>
  (...args: Args<NodeTestFn>) => {
    const { name, options, fn } = parse(args);
    const mode = modeOf(options, form);
    // A test with no function passes in node:test. Vitest refuses such a test, so it gets an empty function.
    const work = async (context: TestContext): Promise<void> => {
      const { skipped, why } = await runTest(name, fn ?? (() => undefined), context.signal);
      if (skipped) context.skip(why);
    };
    if (mode === "todo") vitestTest.todo(name);
    else if (mode === undefined) vitestTest(name, limitOf(options), work);
    else vitestTest[mode](name, limitOf(options), work);
    return Promise.resolve();
  };

const addSuite =
  (form: Mode): NodeTestAdd<NodeSuiteFn> =>
  (...args: Args<NodeSuiteFn>) => {
    const { name, options, fn } = parse(args);
    const mode = modeOf(options, form);
    const work = async (): Promise<void> => void (await fn?.({ name }));
    if (mode === "todo") vitestDescribe.todo(name);
    else if (mode === undefined) vitestDescribe(name, limitOf(options), work);
    else vitestDescribe[mode](name, limitOf(options), work);
    return Promise.resolve();
  };

const withForms = <F>(add: (form: Mode) => NodeTestAdd<F>): NodeTestApi<F> => Object.assign(add(undefined), { skip: add("skip"), todo: add("todo"), only: add("only") });

/** This function adds a test, as `test` of `node:test` does. */
export const test: NodeTestApi<NodeTestFn> = withForms(addTest);
/** This function is `test`. */
export const it: NodeTestApi<NodeTestFn> = test;
/** This function adds a suite, as `describe` of `node:test` does. */
export const describe: NodeTestApi<NodeSuiteFn> = withForms(addSuite);
/** This function is `describe`. */
export const suite: NodeTestApi<NodeSuiteFn> = describe;

const hook =
  (add: (fn: () => Promise<void>, timeout?: number) => unknown) =>
  (fn: NodeHookFn, options: NodeTestOptions = {}): void =>
    void add(() => call(fn, {}), options.timeout);

/** This function adds work before the tests of the file or of the suite. */
export const before: (fn: NodeHookFn, options?: NodeTestOptions) => void = hook(beforeAll);
/** This function adds work after the tests of the file or of the suite. */
export const after: (fn: NodeHookFn, options?: NodeTestOptions) => void = hook(afterAll);
/** This function adds work before each test. */
export const beforeEach: (fn: NodeHookFn, options?: NodeTestOptions) => void = hook(vitestBeforeEach);
/** This function adds work after each test. */
export const afterEach: (fn: NodeHookFn, options?: NodeTestOptions) => void = hook(vitestAfterEach);

/** The default export of `node:test`: `test` with the other functions as its fields. */
const all: NodeTestApi<NodeTestFn> & {
  readonly test: NodeTestApi<NodeTestFn>;
  readonly it: NodeTestApi<NodeTestFn>;
  readonly describe: NodeTestApi<NodeSuiteFn>;
  readonly suite: NodeTestApi<NodeSuiteFn>;
  readonly before: typeof before;
  readonly after: typeof after;
  readonly beforeEach: typeof beforeEach;
  readonly afterEach: typeof afterEach;
  readonly mock: MockTracker;
} = Object.assign(test, { test, it, describe, suite, before, after, beforeEach, afterEach, mock });
export default all;
