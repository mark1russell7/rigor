# @mark1russell7/rigor-testkit

Test helpers:

- `markdownExamples` makes each code block of a Markdown file into a test case. Then the doc and the code cannot drift.
- `runModel` runs model-based tests on `fast-check`, from the entry `@mark1russell7/rigor-testkit/model`. `runModelAsync` runs steps that wait.
- `checkRelations` examines the metamorphic relations of a function on random inputs, from the entry `@mark1russell7/rigor-testkit/metamorphic`.
- `uniformDouble` draws numbers over a range, uniform by value, from the entry `@mark1russell7/rigor-testkit/arbitrary`.
- `rejects` examines an asynchronous operation that must fail, and gives its error.
- `propagationGate` examines one context id over each transport, from the entry `@mark1russell7/rigor-testkit/propagation`.
- `behaviorCheck` gives two functions the same seeded inputs and compares their outputs, from the entry `@mark1russell7/rigor-testkit/behavior`.
- `startOtlpCollector` receives the OTLP exports of a program in another process, from the entry `@mark1russell7/rigor-testkit/otlp`.
- `createFakeEventTarget` records the listeners of browser code in a Node test, from the entry `@mark1russell7/rigor-testkit/fakes`.
- `startChildServer` starts a server of a test in a child process on the port 0, and reads the port that the child got. It is in the entry `@mark1russell7/rigor-testkit/child`.
- `childGroup` stops each child of a test at its end, and `reservePort` gives a port to a program that does not accept the port 0. They are in the same entry.
- `tempFolders` gives temporary folders that go away at the end of each test, from the entry `@mark1russell7/rigor-testkit/temp-folders`.
- `waitUntil` waits until a condition holds. Its error has the last value. It is in the entry `@mark1russell7/rigor-testkit/wait-until`.
- `fakeFetch` is a fake of `fetch` with scripted answers and a record of each call, from the entry `@mark1russell7/rigor-testkit/fake-fetch`.
- `runToStop` stops a program of a test at a step or a time of a stop plan, from the entry `@mark1russell7/rigor-testkit/stop`. The entry `/stop-point` has the child side, with no packages.
- `startXmppServer` gives an XMPP server for a client test, with STARTTLS, a login and steps as data. It is in the entry `@mark1russell7/rigor-testkit/xmpp`.
- `testCertificates` makes the certificates of a TLS server of a test at the time of the test, from the entry `@mark1russell7/rigor-testkit/tls`.
- `countProcessStarts` counts the process starts of each test file and holds each file under a budget. It is in the entry `@mark1russell7/rigor-testkit/process-starts`.
- `gitFixtures` makes the git repositories of a test file with few git starts, from the entry `@mark1russell7/rigor-testkit/git-fixture`.
- `folderFixture` copies a folder tree one time for a test file, and undoes the writes of each test. It is in the entry `@mark1russell7/rigor-testkit/folder-fixture`.
- `holdOutcomePins` holds the outcome of each known fail of a suite, from the entry `@mark1russell7/rigor-testkit/outcome-pins`. `pinsFromRuns` makes the pins again from the reports of CI runs.
- `rigCoverage` gives the gap query of a map of the rigs of a test program, from the entry `@mark1russell7/rigor-testkit/rigs`. `rigPlan` gives few runs that hold each combination that the rigs hold. `joinRigs` adds the rig records of other repositories to a map. `compareCoverage` compares a coverage with a baseline for a gate. `checkRigSource` and the bin `rigor-rigs` check the rig records of one repository.
- `runFlip` shows that a gate can fail: a clean copy passes, and each fault turns the check red for its stated reason. It is in the entry `@mark1russell7/rigor-testkit/flip`, and the bin `rigor-flip` reads the flips from a JSON file.
- `TestCpuReporter` compares the CPU time of each test, times a slow-computer factor, with the timeout of the test. With the option `wallShare`, it also compares the wall time of each test with a part of its timeout. It is in the entry `@mark1russell7/rigor-testkit/test-cpu`.
- `applyPropertyTimeLimit` sets a time limit for each `fc.assert` of fast-check, and a stop at the limit is a failure. The setup file of the entry `@mark1russell7/rigor-testkit/property-limit/setup` does it for a vitest project.
- `withRunSeed` gives each property test a new seed from one run seed, and a failure prints it. The setup file of the entry `@mark1russell7/rigor-testkit/property-seeds/setup` does it for a vitest project.
- `traceInputs` records the files that each test reads, also in its child processes. The setup file of the entry `@mark1russell7/rigor-testkit/test-inputs/setup` does it for a vitest project.
- `planTests` splits a suite over CI jobs from the time of each test, and `reachedTests` selects the tests of a change. They are in the entry `@mark1russell7/rigor-testkit/test-plan`, and `/test-plan/vitest` has the sequencer for vitest.
- `warmPool` keeps browsers, servers and containers warm from test to test, from the entry `@mark1russell7/rigor-testkit/warm-pool`.
- `expectScreenWidth` checks the layout width of a page before a screenshot, from the entry `@mark1russell7/rigor-testkit/screen`.
- `watchNetwork` waits until a page has no open request, and it leaves out the streams. It is in the entry `@mark1russell7/rigor-testkit/network-quiet`.
- `startCapture` starts a capture with the async context and the propagator of a host, from the entry `@mark1russell7/rigor-testkit/otel-active`.
- `unawaitedProperties` finds each property test whose promise no code waits for, from the entry `@mark1russell7/rigor-testkit/awaits`.
- `shiftClocks` moves all clocks of a process by some days, from the entry `@mark1russell7/rigor-testkit/clock-shift`. Its preload finds the tests that depend on the day.
- `refuseFetches`, `countFlushes`, `dropExportSettings` and `limitedTry` guard the runs of a test program, from the entry `@mark1russell7/rigor-testkit/run-guards`.
- `faultedProgram` applies a fault plan of rigor-chaos to a fake program, from the entry `@mark1russell7/rigor-testkit/program-faults`.
- `openTestPage` opens a small page for browser code in Node.js, from the entry `@mark1russell7/rigor-testkit/document`. It counts what a component leaves.
- `fakeIndexedDb` and `fakeLocks` are fakes of the store and of the locks of a browser, from the entry `@mark1russell7/rigor-testkit/indexed-db`.

```sh
npm install --save-dev @mark1russell7/rigor-testkit
```

## Markdown examples

`markdownExamples(files, options)` gives one case for each fenced block of the selected languages. Each case has a name, `<file>:<line>`, and a function `run`. The function `run` writes the block to a module file and imports it. A failed check in a block rejects `run`. The message of the error starts with the name, so it points at the line of the doc.

With Vitest:

```ts no-run
import { describe, it } from "vitest";
import { markdownExamples } from "@mark1russell7/rigor-testkit";

const cases = markdownExamples(["README.md", "docs/guides/lists.md"], {
  imports: { "my-package": "src/index.ts", "my-package/extra": "src/extra.ts" },
});

describe("the examples of the docs", () => {
  for (const example of cases) it(example.name, example.run);
});
```

With `node:test`:

```ts no-run
import { test } from "node:test";
import { markdownExamples } from "@mark1russell7/rigor-testkit";

for (const example of markdownExamples(["README.md"], { imports: { "my-package": "src/index.ts" } })) {
  test(example.name, example.run);
}
```

Write each check of an example as a `node:assert` call. Then the example runs in a test, and a reader can also run it:

````md
```ts
import assert from "node:assert/strict";
import { double } from "my-package";

assert.equal(double(2), 4);
```
````

### The rules

- The option `imports` maps an import specifier to a source file. A block that imports a mapped name gets that file. The other names resolve from the cache folder, so the packages of the project resolve.
- The option `lang` selects the languages, from the first word of the fence. The default is `["ts"]`. The languages are `ts`, `typescript`, `mts`, `tsx`, `js`, `javascript`, `mjs` and `jsx`.
- A block with the flag `no-run`, for example `ts no-run`, gives no case. Use it for a block that does not run alone.
- Each call of `run` writes a new module file, so a block runs again on each call. The file goes away after the run.
- A block runs as a module, so it can use `await` at the top level.
- The loader of the test runner compiles the block. Vitest compiles TypeScript. `node:test` runs TypeScript only with the type stripping of Node.
- Vitest does not compile the packages in `node_modules`. Thus, when this package comes from npm, Vitest does not compile the blocks that it imports. Then a mapped source with `.js` imports of `.ts` files fails. Add this package to `server.deps.inline`:

  ```ts no-run
  // vitest.config.ts
  export default defineConfig({
    test: { server: { deps: { inline: ["@mark1russell7/rigor-testkit"] } } },
  });
  ```

- The default cache folder is `.cache/rigor-testkit` under the option `root`. The default root is the current folder. When the function makes the folder, it writes a `.gitignore` there, so git ignores the files.
- Do not put the cache folder under `node_modules`. Node does not strip the types of a file there, so a TypeScript block fails under `node:test`.
- Under `node:test`, Node runs the mapped source files with no transform. A relative import of a `.ts` file with the extension `.js` fails there. Use `vitest` for that source, or map to the build.

`fencedBlocks(text)` gives each fenced block of a Markdown text with its language, its flags and its line. `mapImports(code, imports, root)` changes the mapped import specifiers of a code text to file URLs.

## An operation that must fail

`rejects(start, what)` starts an operation that must give a rejected promise, and gives the reason of the rejection. It fails, and the message starts with `what`, in these conditions:

- `start` throws at once, before it gives a promise.
- `start` gives a value that is not a promise.
- The promise resolves.

`assert.rejects` of `node:assert` passes when the operation throws at once, and it gives no error. Thus it does not find an API method that throws at once when it must give a rejected promise. For the other checks of a test, use `node:assert`: `assert.ok`, and `assert.deepStrictEqual` for JSON values and maps.

```ts
import assert from "node:assert/strict";
import { rejects } from "@mark1russell7/rigor-testkit";

const store = { get: async (id: string): Promise<string> => Promise.reject(new Error(`no item ${id}`)) };
const error = await rejects(() => store.get("a"), "get of a missing id");
assert.equal((error as Error).message, "no item a");
```

## Model-based tests

`runModel(options)` runs random sequences of steps against a new implementation and a new plain model. It calls `check` before the first step and after each step. `fast-check` shrinks a failure to a short sequence, and the counterexample shows the label of each step.

The entry `@mark1russell7/rigor-testkit/model` imports `fast-check`. Install `fast-check` next to this package. Version 4 and version 5 both work. Version 5 needs Node.js 22.12 or later:

```sh
npm install --save-dev fast-check
```

```ts no-run
import * as fc from "fast-check";
import { expect, it } from "vitest";
import { runModel, step } from "@mark1russell7/rigor-testkit/model";

it("agrees with an array", async () => {
  await runModel({
    create: () => ({ sut: new MyStack<number>(), model: [] as number[] }),
    steps: fc.oneof(
      fc.integer().map((value) => step(`push(${value})`, (sut, model) => {
        sut.push(value);
        model.push(value);
      })),
      fc.constant(step("pop", (sut, model) => expect(sut.pop()).toBe(model.pop()))),
    ),
    check: (sut, model) => expect(sut.toArray()).toEqual(model),
  });
});
```

With `fast-check` 4, `runModel` throws a failure at once and gives nothing. With `fast-check` 5, `fc.assert` always gives a promise, and `runModel` gives that promise. A test with no `await` then does not see the failure, so write `await` in each test. The `await` has no effect with version 4.

The options:

| Option | Default | What it does |
| --- | --- | --- |
| `create` | | It makes a new implementation and a new model for each run. |
| `steps` | | An arbitrary that gives one step. Make each step with `step(label, run)`. |
| `check` | | It compares the implementation with the model, and throws when they do not agree. |
| `maxSteps` | 120 | The maximum length of a sequence. The sequences use the size `medium` of `fast-check`, so some reach this length. |
| `numRuns` | the `numRuns` of `fc.configureGlobal`, or 200 | The number of runs. A long-run lane sets `fc.configureGlobal({ numRuns })`, and each model test uses it. |
| `dispose` | | It releases the implementation after each run, also when a check throws. Use it for timers. |
| `clear` | | It runs before each run, the runs of a shrink included. Use it to clear a spy, so that the spy keeps only the calls of one run. |
| `parameters` | | More parameters of `fc.assert`, for example `seed`. A `numRuns` here replaces the option `numRuns`. |

A spy that keeps each call of each run uses memory for all the runs. Clear it with `clear`. For a property that does not use `runModel`, use the plugin of `fast-check`, which version 4 has from 4.10: `await fc.assert(property, { plugins: [fc.beforeEach(() => spy.mockClear())] })`.

A global plugin of `fast-check` also operates on `runModel`. Before each run, the `beforeEach` plugins run first, then `clear`, then `create`. Thus, with a global plugin that clears the spies, for example `fc.installGlobalPlugin(fc.beforeEach(() => vi.clearAllMocks()))`, `runModel` does not need `clear`.

### Steps that wait

`runModelAsync(options)` runs steps that wait, for example the calls of a network client. It takes the same options as `runModel`. `create`, each step, `check` and `dispose` can give a promise. The runner waits for each promise before the next action, so two steps do not overlap. A step of `step` is also an async step.

```ts no-run
import * as fc from "fast-check";
import { expect, it } from "vitest";
import { asyncStep, runModelAsync } from "@mark1russell7/rigor-testkit/model";

it("agrees with the lifecycle model", async () => {
  await runModelAsync({
    create: async () => ({ sut: await openClient(), model: { state: "open" } }),
    steps: fc.oneof(
      fc.constant(asyncStep("close", async (sut, model) => {
        await sut.close();
        model.state = "closed";
      })),
      fc.constant(asyncStep("connect", async (sut, model) => {
        await sut.connect();
        model.state = "open";
      })),
    ),
    check: (sut, model) => expect(sut.state).toBe(model.state),
    dispose: (sut) => sut.close(),
    numRuns: 50,
    parameters: { plugins: [fc.timeout(10_000)] },
  });
});
```

A step that waits on a network is slow, so set a small `numRuns`. The plugin `fc.timeout` sets the time limit of one run in milliseconds. Version 4 has the plugin from 4.10. An older version has the parameter `timeout`.

## Metamorphic relations

A metamorphic relation tells how the output of a function changes when its input changes in a known way. For example, add `c` to each element of a list, and the mean of the list increases by `c`. A test of a relation needs no oracle of the correct output.

`checkRelations(f, relations, inputs)` examines each relation on random inputs. When one or more relations do not hold, it gives one error. The error names each relation that does not hold, with its counterexample. The set of these relations helps to find the fault. As with `runModel`, wait for the result: it is a promise with `fast-check` 5.

The entry `@mark1russell7/rigor-testkit/metamorphic` imports `fast-check`, and no module of Node.js.

```ts no-run
import * as fc from "fast-check";
import { it } from "vitest";
import { checkRelations, composeRelations, equivariant, permutationInvariant, withinTolerance } from "@mark1russell7/rigor-testkit/metamorphic";

const close = withinTolerance({ absolute: 1e-9, relative: 1e-9 });
const shift = equivariant<readonly number[], number, number>("shift", {
  param: fc.integer({ min: -100, max: 100 }),
  change: (xs, c) => xs.map((x) => x + c),
  map: (mean, c) => mean + c,
  equal: close,
});
const scale = equivariant<readonly number[], number, number>("scale", {
  param: fc.integer({ min: -5, max: 5 }),
  change: (xs, k) => xs.map((x) => x * k),
  map: (mean, k) => mean * k,
  equal: close,
});

it("keeps the relations of a mean", async () => {
  const lists: fc.Arbitrary<readonly number[]> = fc.array(fc.integer({ min: -1000, max: 1000 }), { minLength: 1 });
  const relations = [permutationInvariant<number, number>({ equal: close }), shift, scale, composeRelations(shift, scale)];
  await checkRelations(myMean, relations, lists);
});
```

The functions:

| Function | What it gives |
| --- | --- |
| `equivariant(name, { param, change, map, equal })` | A relation where the follow-up output is `map(f(x), p)`. |
| `invariant(name, { param, change, equal })` | A relation where the follow-up output is equal to the source output. |
| `permutationInvariant({ name, equal })` | The relation of a function of a multiset: a new order of the elements keeps the output. |
| `composeRelations(first, second, { equal })` | The relation of the second change after the first change. The second change gets the follow-up inputs of the first change. |
| `withinTolerance({ absolute, relative })` | A comparison of numbers, arrays and plain objects, with a tolerance on each number. With no tolerance, it is the default comparison. |
| `relationCases(relation, inputs)` | The arbitrary of the cases of a relation, for a property of your own. |
| `relationProperty(f, relation, inputs)` | The property of one relation, for `fc.assert`. `relationPropertyAsync` is for an async function. |
| `checkRelationsAsync(f, relations, inputs)` | The same check as `checkRelations`, for an async function. |

The options in braces are optional, except `param` and `change`, and `map` of `equivariant`.

A relation of your own is an object with `name`, `param`, `change` and `holds`. The method `holds` gives `true` when the relation holds. It gives `false`, or a text that tells the break, when the relation does not hold.

The `param` is an arbitrary, or a function that gives an arbitrary for each input. Use a function when the parameter changes with the input, for example an index in an array.

### The rules

- The function `f` and each `change` must not change their input. A change gives a new value.
- `withinTolerance` accepts two numbers when both are `NaN`, or when the difference is in one of the two limits.
- An infinite number is equal only to the same infinite number.
- `withinTolerance` compares other objects by identity, for example a `Map` or a `Date`. Give your own `equal` for them.
- Each relation gets its own runs. The options `numRuns` and `parameters` apply to each relation.
- The report of a break includes the error of the break. With `fast-check` 4, `includeErrorInReport: false` in `parameters` removes it.
- The function makes the report. Thus it ignores a `reporter` in `parameters`.

## Uniform numbers over a range

`fc.double({ min, max })` draws uniformly over the floats of the range, not over its values. The floats are dense near 0. With the seed 7, only 6.6 % of the values of `fc.double({ min: -1, max: 1 })` have a size above 0.2. Thus a property over a range tests almost only the values near 0.

`uniformDouble({ min, max })` draws uniformly by value. Use it in place of `fc.double` with `min` and `max`:

```ts no-run
import * as fc from "fast-check";
import { uniformDouble } from "@mark1russell7/rigor-testkit/arbitrary";

await fc.assert(fc.property(uniformDouble({ min: -1, max: 1 }), (x) => simplify(x).ok));
```

- Approximately 1 draw in 8 is near `min`, and 1 draw in 16 is near `max`. These draws test the edges of the range. The other draws are uniform.
- The step between two values is `(max - min) / (2^53 - 1)`. Each value is in the range.
- A counterexample shrinks toward `min`.
- `fc.double` with no range still has a use: it draws the special values, for example `-0`, the subnormal numbers and `Number.MAX_VALUE`.

## The propagation gate

The entry `@mark1russell7/rigor-testkit/propagation` examines one claim: one context id goes from a client to a server. From there, it goes to the spans, the log records and the metrics. It uses the OpenTelemetry API only. Install `@opentelemetry/api` 1.10 or later to use it. A program on the SDK 2 also installs `@opentelemetry/api-logs`.

```ts no-run
import { localTransport, propagationGate, formatPropagationReport } from "@mark1russell7/rigor-testkit/propagation";

const report = await propagationGate({
  key: "request.id",
  capture,
  transports: [localTransport(withInternalCall), httpTransport, { name: "port", noRead: "no worker in this test" }],
});
console.log(formatPropagationReport(report));
expect(report.ok).toBe(true);
```

For each transport, the gate sets the value of `key` on the client side and makes one call. The handler on the server side writes a span, a log record and a metric. It also injects the context into the headers of a call to a third party. The gate then examines these claims:

- The handler reads the same value.
- The span and the log record of the handler are in the trace of the client, and have the value as an attribute.
- No metric point has the key as an attribute. For a key of low cardinality, give `cardinality: "low"`.
- The call to the third party has no `baggage` header.

### The rules

- The program under test registers the context manager, the propagator and the processors. The option `capture` gives its records, for example from the in-memory exporters of the SDK.
- A transport with `noRead` gets a "no read" line. That line is not a failure, but it is not a pass.
- A server that takes no caller baggage: give `baggage: "none"`. The gate then sends no value and checks only the `traceparent`. The span and the log record of the handler are in the trace of the client. A call to a third party has a `traceparent` with the same trace id. The check that this call has no `baggage` header stays.
- The flip: the gate also runs a broken copy of each transport that passes, and the copy must fail. The default copy, `losingContext`, runs the handler in the root context. Give your own function in `flip`, for example a copy that removes a header.
- `withValue` and `readValue` set and read the value. The default uses the baggage. Give `withContext` and `contextValue` of the program when it keeps the value in a different way.
- `localTransport(internalCall)` sends the context through a carrier in the same process. `internalCall` marks the call as internal, for a propagator that sends the baggage only on internal calls.
- `formatPropagationReport(report)` gives a Markdown table for the summary of a CI job.

## The capture of the OpenTelemetry SDK

The entry `@mark1russell7/rigor-testkit/otel` gives the spans, the log records and the metric points of a test. Install `@opentelemetry/api` 1.10 or later, and the SDK 3: `@opentelemetry/sdk-trace`, `@opentelemetry/sdk-logs` and `@opentelemetry/sdk-metrics`. The other entries do not load the SDK.

```ts no-run
import { captureTelemetry } from "@mark1russell7/rigor-testkit/otel";

const capture = captureTelemetry({ spanProcessors: [createContextSpanProcessor()] });
const unregister = capture.register();
trace.getTracer("test").startActiveSpan("work", (span) => span.end());
expect((await capture.spans()).map((span) => span.name)).toEqual(["work"]);
metrics.getMeter("test").createCounter("calls").add(2, { route: "/a" });
expect(await capture.metricPoints()).toEqual([{ name: "calls", attributes: { route: "/a" }, type: "sum", value: 2 }]);
await capture.reset();
```

When the program under test starts the SDK, give it the exporters and the reader of the capture:

```ts no-run
const capture = captureTelemetry({ sdk: "external" });
const telemetry = startNodeTelemetry({
  traceExporter: capture.spanExporter,
  logExporter: capture.logExporter,
  metricReaders: [capture.metricReader],
});
const report = await propagationGate({ key: "request.id", capture, transports });
```

### The rules

- With `sdk: "own"` (the default), the capture makes a tracer provider, a logger provider and a meter provider. `register()` sets them as the global providers, and `shutdown()` stops them.
- The options `spanProcessors` and `logProcessors` give the processors of the program. They run before the processor of the capture. The option `views` gives the metric views.
- With `sdk: "external"`, the program starts the SDK. `spans()` and `logRecords()` flush the global providers before they read.
- The metric reader collects only when the test asks, with the delta temporality. Thus `metricPoints()` gives the points after the last collection.
- Each metric point has its `name`, its `attributes`, its `type` and its `value`. For `"sum"` (a counter) and `"gauge"`, the value is a number. For `"histogram"` and `"exponential-histogram"`, it has the count, the sum, the smallest and largest value and the buckets.
- `metricPointsOf(exporter.getMetrics())` gives the points of a metric exporter of the program in the same form.
- `reset()` removes all spans, log records and metric points.
- The capture is also a `PropagationCapture` of the propagation gate.
- The providers of the capture are the providers of the SDK 3. A program on the SDK 2 can use them too, because it writes through the API.
- The SDK 3 uses the logs API of `@opentelemetry/api` 1.10, and the SDK 2 uses `@opentelemetry/api-logs`. The kit loads `@opentelemetry/api-logs` only when the program installs it.
- `register()` sets the logger provider in each logs API of the program. With `sdk: "external"`, `logRecords()` flushes the provider of each API. The propagation gate writes its log record through each API that has a provider.
- The support of `@opentelemetry/api-logs` is a bridge for the programs on the SDK 2. It ends when no user of the kit is on the SDK 2.

### A capture with the context and the headers

`register()` sets only the three providers. With no context manager, a child span has no parent after an `await`, and a log record has no trace. With no propagator, a call has no `traceparent` header. The entry `@mark1russell7/rigor-testkit/otel-active` sets all the parts:

```ts no-run
import { startCapture } from "@mark1russell7/rigor-testkit/otel-active";

const { capture, stop } = startCapture();
afterAll(stop);
```

- Install `@opentelemetry/context-async-hooks` and `@opentelemetry/core` too. The entry `/otel` does not load them.
- The default propagator writes the trace context and the baggage of the W3C. The options `contextManager` and `propagator` replace the defaults, and the other options go to `captureTelemetry`.
- The OpenTelemetry API keeps the first global part of each kind. `startCapture` throws when a context manager, a propagator or a tracer provider is already set, and it changes nothing. Without this check, the capture stays empty and no line tells it.
- `stop` removes the global parts. A test can read the capture after it.

### The probe of the span ends

The SDK does not export a span with no end. Thus a test that reads `spans()` sees nothing of it. The SDK also drops a second `end()` of a span with only a diag message. The probe finds the two faults.

```ts no-run
import { assertSpansEnded, captureTelemetry } from "@mark1russell7/rigor-testkit/otel";

const capture = captureTelemetry();
const span = capture.tracerProvider.getTracer("test").startSpan("work");
assertSpansEnded(capture); // Error: 1 span did not end one time: the span "work" has no end
span.end();
assertSpansEnded(capture); // passes
```

- `capture.spanEnds` is the probe. It is a span processor that records each span that starts, each call of its `end()` and its end in the SDK.
- With `sdk: "own"`, the probe is the first processor of the tracer provider of the capture. With `sdk: "external"`, give `capture.spanEnds` to the SDK as a span processor.
- `assertSpansEnded(capture)` throws an `Error` that names each span with no end and each span that ended more than one time.
- `spanEndFaults(capture)` gives the two lists as data: `open` and `endedAgain`.
- `createSpanEndProbe()` makes a probe for a tracer provider of your own. The two functions also accept a probe.
- `reset()` of the capture also removes the records of the probe.

## A scripted HTTP server

The entry `@mark1russell7/rigor-testkit/http` gives an HTTP/1.1 server for the fixtures of a client test. Each route has a list of replies, as data. It uses only `node:http`. Its WebSocket routes also need the optional peer `@mark1russell7/rigor-proxy`.

```ts no-run
import { startScriptedServer } from "@mark1russell7/rigor-testkit/http";

const server = await startScriptedServer({
  routes: [
    {
      path: "/alerts/active",
      replies: [
        { body: fixture, fields: { "content-type": "application/geo+json" } },
        { status: 429, fields: { "retry-after": "120" } },
        { body: ['{"features":[', "]}"], framing: "chunked" },
      ],
    },
  ],
});
// The client under test uses server.url, or a fault proxy in front of server.port.
expect(server.requests.map((request) => request.target)).toEqual(["/alerts/active?area=KS"]);
await server.close();
```

### The rules

- A request gets the replies of the first route that matches its method and path. The default method is `GET`.
- A path with `?` matches the whole target. A path with no `?` matches the path of the target, with any query.
- The replies of a route go in their order. After the end of the list, the route gives its last reply again.
- A request that no route matches gets `unmatched`. The default is the status 404 with no body.
- `requests` holds each request: its connection, method, target, fields, body, route and reply.

### The framing of a body

| `framing` | The end of the body | A cut inside the body |
|---|---|---|
| `length` (the default) | `content-length` | The client sees it. |
| `chunked` | Each part of the body is one chunk, then the last chunk. | The client sees it. |
| `close` | No length. The server closes the connection after the body. | The client cannot see it. |

- A list of parts in `body` gives one write for each part. With `chunked`, each part is one chunk. Thus each part is one frame of the HTTP framers of `@mark1russell7/rigor-proxy`.
- `delayMs` holds the head, and `gapMs` holds each part after the first. A slow or silent server uses them.
- `stopAfter` writes only that number of parts. Then the server writes nothing more, and keeps the connection open. This is also true when the number is the count of the parts or more.
- The server sends no `date`. Thus the same script gives the same bytes on each run.

### The place of a reply on the wire

The record of each request has `wire`, the place of its reply in the bytes of the connection. A fault plan of `@mark1russell7/rigor-proxy` with a `byte` point uses it.

| Field | Value |
|---|---|
| `offset` | The bytes that the server sent on the connection before the reply. |
| `head` | The bytes of the status line and the fields, with the empty line. |
| `body` | The bytes of the body on the wire. With `chunked`, the size lines are in this count. |
| `whole` | True when the server sent the whole reply. |

- The first byte of the body is at `offset + head` of the down direction.
- The server sends the head alone, before the body. Thus `head` is known before the first part.
- A test can measure the place with one request, then cut a second connection at the same place. The same script gives the same bytes.

### WebSocket routes

The option `webSockets` gives WebSocket routes (RFC 6455) on the same port as the HTTP routes. Each route has a list of sessions, as data. A session is the reply to the handshake and the steps of the server. Thus a test of a client that starts with HTTP and goes to WebSocket has one server.

```ts no-run
import { messagesOf, startScriptedServer } from "@mark1russell7/rigor-testkit/http";

const server = await startScriptedServer({
  routes: [{ path: "/engine.io/", replies: [{ body: openPacket }] }],
  webSockets: [
    {
      path: "/engine.io/",
      sessions: [{ steps: [{ send: "3probe" }, { receive: 2 }, { send: "", opcode: 9 }, { close: { code: 4000, reason: "bye" } }] }],
    },
  ],
});
// The client under test uses server.url for HTTP and server.webSocketUrl for WebSocket.
expect(messagesOf(server.webSockets[0].frames)).toEqual(["2probe", "5"]);
await server.close();
```

These routes load the frame codec of `@mark1russell7/rigor-proxy`. Install it next to `@mark1russell7/rigor-testkit`. A server with no WebSocket routes does not load it.

| Step | The server |
|---|---|
| `send` | Sends one frame. Text is a text frame, and bytes are a binary frame. `opcode`, `fin`, `rsv` and `mask` change the frame. |
| `raw` | Sends the bytes as they are, for example a part of a frame. |
| `receive` | Waits until it has this number of messages from the client, counted from the start. After `limitMs`, it goes to the next step. |
| `close` | Sends a close frame with `code` and `reason`, or with no payload. |
| `end` | Closes its side of the TCP connection, with no close frame. |
| `destroy` | Resets the TCP connection. |

- Each step can have `delayMs`, a time before the step. After the last step, the server keeps the connection open.
- The sessions of a route go in their order. After the end of the list, the route gives its last session again.
- An upgrade request that no route matches gets the status 404.
- `handshake` changes the reply to the handshake. A `status` other than 101 refuses the connection. `accept: "wrong"` or `"none"` breaks the accept value. `protocol` sets a subprotocol.
- The server answers a ping with a pong. It answers a close frame with a close frame and the same code, then closes the connection. `answerPing: false` and `answerClose: false` stop these answers.
- `webSockets` holds a record of each connection: its target, the fields of its request and the frames of the client. It also holds the writes of the server and the time of the close.
- `messagesOf` joins the frames of each message into its text or its bytes.
- A client that sends bytes that are not a frame gets a reset. Its record has `invalid: true`.

### A peer in another process

The entry `@mark1russell7/rigor-testkit/http-peer` starts a scripted server in another process, for example in a container. Thus the client under test and its peer are the two ends of a real network.

Start the bin `rigor-peer` in the other process. It prints one line of JSON with the URL of its control server.

```sh
rigor-peer --host 0.0.0.0 --port 9000
```

```ts no-run
import { startRemotePeer } from "@mark1russell7/rigor-testkit/http-peer";

const peer = await startRemotePeer("http://127.0.0.1:9000", { routes, webSockets, listen: { port: 9001 } });
// The client under test uses peer.url or peer.webSocketUrl.
const { requests, webSockets: connections } = await peer.close();
```

- Each call of `startRemotePeer` starts a peer of its own, so each case has its own script and its own records.
- The script is the options of `startScriptedServer`, with no `ledger`. A body and a frame can have bytes.
- `records()` gives the records at this time. `close()` stops the peer and gives its last records.
- `listen.port` of the script is the port of the peer. A container needs it, because Docker publishes named ports only.
- The control server has no access check. Give it an address that only the test can reach.
- `startPeerControl` starts the control server in the process of the caller.

### The connection ledger

A connection ledger records each TCP connection of a peer. A test can see which side ended each connection, and when. It can also end a connection by its number.

```ts no-run
import { createConnectionLedger, nextEvent, quietWithin, startScriptedServer } from "@mark1russell7/rigor-testkit/http";

const ledger = createConnectionLedger();
const server = await startScriptedServer({ routes, webSockets, ledger });
// The client under test connects. Then the peer ends the connection 0, and the client opens the connection 1.
ledger.end(0, "reset");
await nextEvent(ledger.events(), (event) => event.kind === "open" && event.connection === 1, { limitMs: 2_000 });
// After close() of the client, each connection ends in 1 s, and no connection opens.
const after = ledger.now();
client.close();
expect(await quietWithin(ledger.events(), { after, limitMs: 1_000, hold: true })).toMatchObject({ open: [], late: [] });
await server.close();
ledger.finish();
```

| Field of a record | Value |
|---|---|
| `connection` | The number of the connection, from 0. The records of the server use the same number. |
| `openedAt`, `endedAt` | The times of the open and the end on the clock of the ledger. `endedAt` is null while the connection is open. |
| `by` | `peer` or `client`: the side that ended the connection. |
| `how` | `fin` for a normal close of TCP, or `reset` for a reset, an error or a destroy. |
| `error` | The code of the socket error, for example `ECONNRESET`, or null. |
| `bytesUp`, `bytesDown` | The bytes from the client and the bytes to the client. |

- The clock is `performance.now()`, or the option `now`. A test reads the same clock with `ledger.now()`.
- The first sign of an end decides the side. The end of the client stream is `client`. A call of `end()` on the socket of the peer is `peer`.
- `ledger.end(n, "fin")` closes the connection `n` from the peer, and `ledger.end(n, "reset")` resets it.
- `events()` gives a stream of the open and end events. Each stream starts at the first event. It ends after `finish()` and the end of each connection.
- `quietWithin` and `nextEvent` read a stream with a time limit. `connectionsOf` gives the records of a list of events.
- `attach(server)` tracks each connection of a server of `node:net`, for example a raw TCP peer. The peer reads each socket. Then the ledger sees the end of the client.
- The ledger adds a listener of `error` to each socket. Thus a socket error of a tracked socket does not stop the process.

## A scripted XMPP server

The entry `@mark1russell7/rigor-testkit/xmpp` gives an XMPP server for the fixtures of a client test (RFC 6120). The negotiation and the steps of each connection are data. The server uses `node:net` and `node:tls`.

The entry `/xmpp` reads the XML of the client with the package `ltx`. Install it next to this package. The other entries do not load it:

```sh
npm install --save-dev ltx
```

Without `ltx`, the import of `/xmpp` throws an `Error` that gives this command. The entry loads the package with a top-level `await`, so `require()` cannot load the entry. Use `import`.

```ts no-run
import { testCertificates, trustCertificate } from "@mark1russell7/rigor-testkit/tls";
import { startXmppServer } from "@mark1russell7/rigor-testkit/xmpp";

const certs = testCertificates({ names: ["example.org"] });
const untrust = trustCertificate(certs.ca);
const server = await startXmppServer({
  domain: "example.org",
  tls: certs,
  accounts: [{ username: "operator", password: "a-password" }],
  sessions: [
    {
      steps: [
        { receive: "presence" },
        { send: "<presence from='{{to}}' to='{{jid}}'><x xmlns='http://jabber.org/protocol/muc#user'><status code='110'/></x></presence>" },
        { send: "<message from='room@conference.example.org/feed' to='{{jid}}' type='groupchat'><body>one</body></message>" },
        { close: { condition: "system-shutdown" }, delayMs: 50 },
      ],
    },
  ],
});
// The client under test connects to server.url, or to a fault proxy in front of server.port.
expect(server.connections[0].stanzas.map((stanza) => stanza.name)).toEqual(["presence"]);
await server.close();
untrust();
```

### The negotiation

The server does the negotiation of RFC 6120 from the script of the connection. Then it does the steps.

| The client sends | The server |
|---|---|
| The stream header | Sends its own header and the features. A header to another domain gets the stream error `host-unknown`. |
| `<starttls/>` | Sends `<proceed/>`, then does the TLS handshake with the `tls` of the options. |
| `<auth mechanism='PLAIN'>` | Sends `<success/>` for an account of the options, or a SASL failure. |
| `<iq type='set'><bind/></iq>` | Sends the full JID: the user name, the domain and the resource of the client. The default resource is `rigor-<n>`. |
| Another element before the bind | Sends the stream error `not-authorized`. |
| XML that is not well formed | Sends the stream error `not-well-formed`. |

- `startTls` of a session tells how the server offers STARTTLS. With `required` (the default), the login comes only after TLS. `optional` offers the two together. `none` offers no TLS.
- A login with no TLS gets `encryption-required` when the mode is `required`.
- With no option `accounts`, each login with SASL PLAIN gets success. An empty list refuses each login.
- `sasl` of a session gives one SASL failure to each login.
- The sessions go in their order, one for each connection. After the end of the list, the server gives the last session again.
- The record of a connection keeps the user name of the login. It does not keep the password.

### The steps

| Step | The server |
|---|---|
| `send` | Sends one or more whole XML elements in one write. |
| `raw` | Sends text or bytes as they are, for example XML that is not well formed. |
| `receive` | Waits for the next stanza with this name and these `attrs`, and skips each other stanza. After `limitMs`, it goes to the next step. |
| `close` | Sends a stream error with the `condition`, when the step has one. Then it sends `</stream:stream>` and ends TCP. |
| `end` | Closes its side of the TCP connection, with no close of the stream. |
| `destroy` | Resets the TCP connection. |

- Each step can have `delayMs`, a time before the step. After the last step, the server keeps the connection open.
- A reset deletes the bytes that the client did not read yet. Thus a reset after a write needs a `delayMs`.
- A `send` can hold the tokens `{{jid}}`, `{{bare}}`, `{{resource}}` and `{{domain}}` of the bind. `{{id}}` and `{{to}}` come from the stanza of the last `receive`.
- The server writes each value of a token as XML text.
- The server answers the close of the stream of the client with its own close. With `answerClose: false`, it records the close and sends nothing.
- `checkXmppServer` and `checkXmppStep` give each problem of a script. `startXmppServer` throws a `RangeError` for them.

### The place of a write on the wire

The record of each connection has `wire`, the place of each write of the server in the bytes of the TCP connection. A fault plan of `@mark1russell7/rigor-proxy` with a `byte` point uses it.

- `offset` is the count of bytes that the server sent before the write. `length` is the count of bytes of the write.
- After STARTTLS, the counts include the TLS records and the handshake. `xml` holds the text of the write, before TLS.
- `step` is the number of the step of the write. It is -1 for a write of the negotiation.
- The keys of `/tls` are Ed25519 keys, so each set of certificates of the same names has the same size. Thus the same script gives the same counts on each run.

## The certificates of a TLS test

The entry `@mark1russell7/rigor-testkit/tls` makes a certificate authority and a server certificate at the time of the test. Thus no key goes into git. It uses only `node:crypto` and `node:tls`, with no peer.

- `testCertificates({ names })` gives `ca`, `cert` and `key` in PEM. The names are DNS names and IP addresses. A DNS name can start with the label `*`.
- The certificates are valid from one hour before the call, for one day. The options `from` and `days` change this.
- A client with the option `ca` trusts the server.
- `trustCertificate(ca)` adds the authority to the default authorities of the process. Then a client with no `ca` option trusts the server.
- `trustCertificate` gives a function that puts back the authorities from before. It needs Node.js 22.19 or 24.5.

## A stand-in OTLP collector

The entry `@mark1russell7/rigor-testkit/otlp` gives an OTLP/HTTP collector for a check of a program in another process. The capture of the SDK cannot see into that process. It uses the scripted server of the entry `/http`, and it has no dependency.

A change of the load order can break the instrumentations with no error. The service operates, and some spans are missing. A check of the service in CI finds this:

```ts no-run
import { startOtlpCollector } from "@mark1russell7/rigor-testkit/otlp";

const collector = await startOtlpCollector();
const service = spawn("node", ["server.js"], { env: { ...process.env, OTEL_EXPORTER_OTLP_ENDPOINT: collector.endpoint } });
const missing = await collector.waitFor(["@opentelemetry/instrumentation-http", "@opentelemetry/instrumentation-pg"], {
  poke: () => fetch("http://127.0.0.1:3000/health"),
});
expect(missing).toEqual([]);
service.kill();
await collector.close();
```

### The rules

- The collector reads the paths `/v1/traces`, `/v1/metrics` and `/v1/logs`. Its reply to each export is the status 200 with the body `{}`.
- The collector reads OTLP JSON, the default of `@opentelemetry/exporter-trace-otlp-http`. An export in protobuf or with gzip counts in `unread`, not in `counts`.
- `counts(signal)` gives the count of the items of each scope. A scope with no name has the key `""`.
- `names(signal)` gives the names of the spans, the names of the metrics, or the event names of the log records. A log record with no event name has a count and no name.
- `waitFor` starts `poke`, then reads, until each scope has an item or the time ends. A poke that rejects does not stop the wait.
- The default signal of each method is `traces`.

## A fake event target

The entry `@mark1russell7/rigor-testkit/fakes` gives test fakes of browser objects for tests in Node. `createFakeEventTarget` records the listeners of browser code:

```ts no-run
import { createFakeEventTarget } from "@mark1russell7/rigor-testkit/fakes";

const page = createFakeEventTarget();
const stop = trackPageLifecycle({ target: page });
page.dispatch("pagehide", { persisted: false });
stop();
expect(page.listeners()).toEqual([]);
```

### The rules

- `dispatch` sends the event to the capture listeners first, then to the other listeners. A browser does the same at the target.
- A second addition with the same type, listener and phase does nothing, as in a browser. The option `true` is the same as `{ capture: true }`.
- The target removes a listener with `once` after the listener gets one event.
- A listener that an earlier listener removes does not get the event. A listener that an earlier listener adds gets the next event.
- `listeners()` gives a copy of the listeners, in the order of their addition.

## A small page

The entry `@mark1russell7/rigor-testkit/document` opens a page for the test of a component in Node.js. It has no dependency. `openTestPage` puts the globals of a browser in place, and `close` gives the old globals back.

```ts
import assert from "node:assert/strict";
import { openTestPage } from "@mark1russell7/rigor-testkit/document";

const page = openTestPage({ body: "<main></main>", install: false });
// The component of the test: a button that counts its presses.
const button = page.document.createElement("button");
let presses = 0;
const count = () => void (button.textContent = String((presses += 1)));
button.addEventListener("click", count);
page.find("main").append(button);

page.find("main > button").click();
assert.equal(page.find("button").textContent, "1");
button.removeEventListener("click", count);
assert.deepEqual(page.left(), { listeners: 0, observers: 0, frames: 0 });
```

| Part | What the page has |
| --- | --- |
| Tree | Elements, texts, fragments, SVG elements and shadow roots, with the moves of a browser. |
| Selectors | Tags, `#id`, classes, attributes, `:scope`, `:not()`, the space, `>` and the comma. |
| Events | The capture phase and the bubble phase, `once`, `signal`, and the host in place of a node in a shadow root. |
| Default actions | A submit button, a check box, a radio button, a details box, a dialog and the focus. |
| Window | Observers of changes, sizes and crossings, `matchMedia`, frames and `getComputedStyle`. |

- `find` and `findAll` also read the shadow roots. `find` throws when the page has no element or more than one.
- `left()` counts the listeners, the observers and the frames that a component leaves. A leak test compares it with zero.
- `settle()` runs the frames and the started promises. It throws when the frames have no end.
- `getComputedStyle` gives the style of the element, and then the option `tokens`. Both `getPropertyValue("color-scheme")` and `colorScheme` read a value.
- `media(query).set(true)` changes a media query, `resize` tells the size observers, and `cross` tells the crossing observers.
- The page has no layout. A test sets the `box` of an element.
- The page does not guess. An unknown selector or a markup with no end tag throws.
- An error of a listener goes to the caller of `dispatchEvent`. A browser only reports it.

The types of the page are its own, so give `page.document as unknown as Document` to code with the types of a browser. Keep the layout, the style rules and the real input for a browser test.

## A fake IndexedDB

The entry `@mark1russell7/rigor-testkit/indexed-db` gives the databases of one browser in memory, and its locks:

```ts no-run
import { fakeIndexedDb, fakeLocks } from "@mark1russell7/rigor-testkit/indexed-db";

const db = fakeIndexedDb();
const tab = fakeLocks();
const shelf = openShelf({ indexedDB: db, locks: tab() });
db.full = true; // each write fails, as on a device with no room
await expect(shelf.save(part)).rejects.toThrow("no room");
expect(db.rows("shelf", "parts")).toEqual([]);
```

- A value goes in and out as a copy. The keys have the order of IndexedDB.
- A transaction ends after its last request. A request that fails undoes all writes of its transaction, and an upgrade that fails leaves the old stores.
- Only `onupgradeneeded` can change the stores. A read-only transaction refuses a write.
- The fake has no index, no cursor, no key range and no key generator.
- `fakeLocks()` makes the locks of one browser, and each call of its result makes a tab. `close` of a tab gives back its locks.

## A server in a child process

The entry `@mark1russell7/rigor-testkit/child` starts a server of a test in a child process. The child listens on the port 0 and reports the port that it got. The test reads that port. It uses only modules of Node.js.

Do not pick a free port, close it and give it to a child. Another process can take the port before the child listens. With the port 0, the system gives the port at the listen.

```ts no-run
import { childServerGroup } from "@mark1russell7/rigor-testkit/child";

const children = childServerGroup();
afterEach(() => children.stopAll());

const server = await children.start({
  command: process.execPath,
  args: ["server.js", "--port", "0"],
  report: { from: "stdout", pattern: /^listening on (\d+)$/ },
});
const response = await fetch(`http://localhost:${server.port}/health`);
```

### The report of the port

| `report.from` | The child reports its port | The fixture reads it |
|---|---|---|
| `stdout` (the default) or `stderr` | In a line of its standard output or of its standard error. | It tests each complete line with `pattern`. The first group is the port. The default pattern `PORT_LINE` matches a line with only the port. |
| `file` | In a ready file at `path`. | It reads the file each `pollMs`. `portOfText` gives the port of a number alone or of a JSON object with a field `port`. |
| `poll` | In a place that the test knows, for example a lockfile with the process id of the child. | It starts `read(child)` each `pollMs` until the function gives a port. |

### The rules

- `startChildServer` starts the child with no shell. The promise gives the port when the child reports it.
- A pattern matches a line with its color codes or without them. Thus a child with `FORCE_COLOR` can log its port.
- The promise rejects with a `ChildServerError` when the child ends, does not start, or reports a number that is not a port.
- It also rejects when the child reports no port in `timeoutMs` (10 000 by default), or when `signal` aborts.
- With `ready`, the promise also waits for a line of the standard output or the standard error that matches `ready`. This line can come before the port or after it.
- Give `ready` the last line of the startup. Then `output()` holds each line of the startup when the promise gives the port.
- Before it rejects, the fixture stops the child. The error holds the process id, the exit and the last output of the child.
- `stop()` sends `SIGTERM`, then `SIGKILL` after `stopGraceMs` (2 000 by default). Each call gives the same promise.
- `childServerGroup()` keeps each child that it starts. `stopAll()` stops them, for the end of each test.
- `output()` gives the last 256 KiB of the standard output and the standard error of the child.

### A program that needs its port before its start

Some programs do not accept the port 0, or they do not tell the port that they got. `reservePort` gives a port for such a program:

```ts no-run
import { reservePort } from "@mark1russell7/rigor-testkit/child";

const { port, release } = await reservePort();
// Start the program with the port, and stop it at the end of the test
await release();
```

- The port is below the ports that the system gives by itself. Thus no server with the port 0 and no outgoing connection gets it.
- The function holds a guard until `release()`: a listener on the port before it. Each other call on the computer sees the guard and takes another pair.
- A port with a user gives the next pair. When each pair has a user, the promise rejects.
- `from` and `to` set the range of the ports. The default is 10 240 to 32 767, or less when the system starts its own ports below 32 768. When the system gives all ports by itself, the range is 10 240 to 32 767.
- Two calls see each other only with the same `host`. Use one address for all the programs of a computer.
- Call `release()` after the end of the program. The end of the process also closes the guard.
- A program with a fixed port in the range can still take the port before your program does. So use the port 0 where you can.

### A child that ends with its test

`childGroup` starts children and stops them all at the end of each test. Give it the hook of your test framework:

```ts no-run
import { afterEach, expect, it } from "vitest";
import { childGroup } from "@mark1russell7/rigor-testkit/child";

const children = childGroup({ after: afterEach });

it("reports the count of the rows", async () => {
  const worker = await children.start({ command: process.execPath, args: ["worker.js"] });
  const [, rows] = await worker.line(/^rows (\d+)$/);
  expect(rows).toBe("3");
  expect(await worker.ended).toEqual({ code: 0, signal: null });
});
```

- The hook runs after a failed test too, so no child of the group stays. A child that is not ready also stops.
- The group stops only the processes that it started. A program that starts more processes ends them itself.
- `line(pattern)` gives the match of the first line on the standard output or the standard error, also of a line before the call.
- `line` rejects when the child ends with no such line, and at `timeoutMs`. The error has the last output of the child.
- `ended` gives the exit code and the signal. It does not reject.
- `startServer` of the group takes the options of `startChildServer`.
- With `stdin: "pipe"`, the test writes to `child.stdin`. With `ipc: true`, the test and a Node.js child send messages.

## A stop of a process

The entry `@mark1russell7/rigor-testkit/stop` applies a stop plan of `@mark1russell7/rigor-chaos` to a program of a test. The program uses `stopPoint` at each point of interest. The harness stops the child at the point of a stop, and the test examines the state that the child left.

```ts no-run
// The program of the test, in its own file
import { stopPoint } from "@mark1russell7/rigor-testkit/stop";

stopPoint("before the commit");
db.exec("COMMIT");
stopPoint("after the commit");
```

The entry `/stop` imports `@mark1russell7/rigor-chaos`. Install it next to this package. The other entries do not load it:

```sh
npm install --save-dev @mark1russell7/rigor-chaos
```

Without `@mark1russell7/rigor-chaos`, the import of `/stop` throws an `Error` that gives this command. The entry loads the package with a top-level `await`, so `require()` cannot load the entry. Use `import`.

```ts no-run
// The test
import { stopPlan } from "@mark1russell7/rigor-chaos";
import { countStops, runToStop } from "@mark1russell7/rigor-testkit/stop";

const program = { command: process.execPath, args: ["writer.ts", file] };
const plan = stopPlan({ within: { step: await countStops(program) }, draws: 16 }, "writer");
for (const stop of plan.stops) {
  const run = await runToStop({ ...program, stop });
  // Open the file, and examine it. run.lastStep and run.lastLabel tell the point of the stop.
}
```

### The rules

- Each call of `stopPoint` is the next step, from 0. Without the variable `RIGOR_STOP`, the function does no work.
- At a stop at a step, the child writes its progress, then sends the signal to itself. Thus no work after the point runs.
- At a stop at a time, the harness sends the signal to the child. `lastStep` is the last point before the signal.
- A rerun with `{ step: run.lastStep }` replays the nearest point before a stop at a time.
- `stopped` is `false` when the child ends before the point of the stop.
- For a stop at a time, an exit code of 0 also gives `stopped: false`. The child got to its end, also if the signal went to it.
- `countStops` starts the program with no stop, and gives the number of its points. It rejects for an exit code that is not 0.
- `runToStop` rejects when the child does not start, or does not end in `timeoutMs` (60 000 by default).
- The first use of `stopPoint` removes `RIGOR_STOP` from the environment. Thus a later child of the program does not stop.

### A harness that starts the child itself

A harness that starts the program in a container or on a different machine does not use `runToStop`. It uses the same order and the same progress file:

- `stopOrderOf(stop, progress)` gives the value of `RIGOR_STOP`, with the path of the progress file in the child.
- For a stop at a time, the order has no step. The harness sends the signal at the time.
- `stopOccurred({ stop, lines, sent, exit })` gives the value of `stopped`, with the rule of `runToStop`.
- `parseProgress(text)` gives the lines of the progress file. It ignores a last line that the child did not write completely. It also ignores a JSON value that is not a progress line, for example `5` or `{}`.
- Start each child after the first stop point, or remove `STOP_ENV` from its environment. An earlier child gets the order. It writes its own steps from 0 to the same progress file, and it stops itself at the step of the stop.
- An order that is not valid stays in the environment. Each call of `stopPoint` then throws its `RangeError`.
- After `SIGTERM`, a program with a handler continues until its handler ends it. A handler does not keep the event loop open.

### A child with no packages

The entry `@mark1russell7/rigor-testkit/stop-point` has the child side: `stopPoint`, `parseProgress`, `STOP_ENV` and the types of the order. It imports only modules of Node.js. Thus a copy of its built file works in a container with no `node_modules`:

```sh
cp node_modules/@mark1russell7/rigor-testkit/build/stop-point.js subject/
```

```js
// The program in the container
import { stopPoint } from "./stop-point.js";

stopPoint("before the fsync");
```

- The entry `/stop` gives the same functions from the same module. Thus a program that imports the two entries has one sequence of steps.
- The child examines only that the signal of the order is a signal of Node.js. `stopOrderOf` of `/stop` examines the signal of the plan.
- The build stops when `build/stop-point.js` imports a module that is not a `node:` module.

### The limits

- A stop of a process is not a power cut. The kernel keeps each write that the process gave to it, also after `SIGKILL`.
- Only a power cut or a crash of the kernel loses the writes that are not on the disk. A test of a process stop does not examine that case.
- On Windows, `SIGTERM` and `SIGKILL` both end the process at once. The process cannot catch `SIGTERM`. Do the tests of `SIGTERM` on Linux or macOS.
- The signal goes only to the child. A child of the program continues after the stop.
- The harness keeps only the last 2,000 characters of each output of the child. It reads the progress file one time, after the end of the child, line by line. It keeps only the count, the last line and the line of the stop, so the count of the stop points has no limit. One progress line can have 67,108,864 UTF-16 code units. `parseProgress` takes one text, so the string limit of V8 stays for its callers. A procedure does not wrap the harness.
## A behavior check

The entry `@mark1russell7/rigor-testkit/behavior` gives two functions the same seeded inputs, and compares their outputs. The result is evidence on the draws only. It is not a proof that the two functions are equal. The inputs come from an input family of `@mark1russell7/rigor-generators`, or from a list.

The entries `/behavior` and `/rigs` import `@mark1russell7/rigor-generators`. It is a dependency of this package, thus an install of this package also installs it.

```ts no-run
import assert from "node:assert/strict";
import { behaviorCheck } from "@mark1russell7/rigor-testkit/behavior";

const family = {
  name: "plane",
  dimensions: [
    { name: "x", min: -10, max: 10 },
    { name: "y", min: -10, max: 10 },
  ],
};
const result = behaviorCheck((p) => Math.max(p.x, p.y), (p) => (p.x > p.y ? p.x : p.y), { family, seed: "max", count: 200 });
assert.equal(result.equal, 200);

const lists = behaviorCheck(localMedian, median, { inputs: [[3, 1, 2], [4, 1], [7]] });
```

| Function | What it does |
| --- | --- |
| `behaviorCheck(a, b, options)` | It applies `a` and `b` to each draw in this process. It gives the counts and the first difference. |
| `behaviorDigest(fn, options)` | It applies one function to each draw, and gives the hash of each outcome as JSON data. |
| `compareDigests(x, y)` | It compares two digests of the same draws, and gives the counts of `behaviorCheck`. |
| `behaviorDraws(options)` | It gives the inputs of a check, in the order of the draws. |
| `behaviorForm(value)` | It gives the stable form of a value: the text that the default equality compares. |

### The draws

| Option | Default | What it does |
| --- | --- | --- |
| `family` | | The input family. Each draw is a point with one value for each dimension, by name. |
| `seed` | | The seed of the draws: a number, or a name. The same seed gives the same draws. |
| `count` | | The count of draws, an integer from 1. |
| `design` | `latin` | `latin` puts one draw in each of `count` strata of each dimension. `random` draws independent uniform points. |
| `inputs` | | A list of inputs in place of a family. Each item is one draw. |
| `equal` | the stable form | It tells if two outputs are equal. Use it for a tolerance. `behaviorCheck` only. |
| `copy` | `structuredClone` | It gives a copy of an input. Each function gets its own copy, so a change to an input does not go to the other function. |

- Give a family, a seed and a count, or give a list of inputs. The check refuses the two together, and a bad option, with a `RangeError`.
- The seed gives one random stream `random(seed)`. Its fork `family` gives the parameters of the dimensions. Its fork `design` gives the unit points.
- For one seed and two deterministic functions, the result is always the same.
- A function takes one input. To examine a function with more parameters, give a function that spreads the point, for example `(p) => clamp(p.x, p.lo, p.hi)`.
- The check accepts synchronous functions only. A promise has no stable form, so the default equality refuses it with a `TypeError`.

### The result

| Field | What it is |
| --- | --- |
| `count` | The count of draws. |
| `equal` | The draws where the two functions gave equal values. |
| `different` | The draws where the two functions gave values that are not equal. |
| `bothThrew` | The count of draws where the two functions threw. The check does not compare the two errors. These draws are not differences. |
| `onlyAThrew`, `onlyBThrew` | The index of each draw where only one function threw. Each of these draws is a difference. |
| `firstDifference` | The first draw where the values are not equal, or only one function threw: its index, its input and the two outcomes. It is absent when the functions agree on each draw. |

The sum of `equal`, `different`, `bothThrew` and the two lists is `count`. The two functions have the same behavior on the draws when `equal` is `count`.

### The stable form

The default equality compares the stable form of each output. The stable form is the canonical JSON (RFC 8785) of a tagged form. RFC 8785 has no form for some values. The tagged form writes each of them as an object with one key that starts with `$`:

| Value | Tagged form | The effect |
| --- | --- | --- |
| `NaN`, `Infinity`, `-Infinity`, `-0` | `{"$number":"NaN"}`, `{"$number":"-0"}` and the related texts | `NaN` is equal to `NaN`. `-0` and `0` are not equal. |
| `undefined` | `{"$undefined":true}` | `{ a: undefined }` and `{}` are not equal. A hole of an array is `undefined`. |
| a `bigint` | `{"$bigint":"12"}` | `12n` and `12` are not equal. |
| a string with a lone surrogate | `{"$utf16":[97,55296]}`, the code units | RFC 8785 refuses this string. The tag keeps it. |
| a `Map`, a `Set` | `{"$map":[[key, value]]}`, `{"$set":[item]}` | The order of insertion has no effect. |
| a `Date`, a `RegExp`, an `Error` | `{"$date":5}`, `{"$regexp":"/a/g"}`, `{"$error":{"message","name"}}` | Two errors with the same name and message are equal. |
| a key that starts with `$` | the key with one more `$` | A plain object cannot have the form of a tag. |

- An object with a method `toJSON` gives the form of the result of that method.
- Other objects keep their own enumerable string keys, as in JSON. The form does not keep the class of an object.
- The keys of an object have no order. The items of an array keep their order.
- A function, a symbol, a promise and a cycle have no stable form. The check refuses them with a `TypeError`. Give `equal` for such an output.

### Two repositories in two processes

When the two functions are in two repositories, each repository applies its function in its own process. `behaviorDigest` gives the digest of one function, and `compareDigests` compares two digests. Thus the check needs no process runner.

```ts no-run
// In each repository, with the same options:
import { behaviorDigest } from "@mark1russell7/rigor-testkit/behavior";

process.stdout.write(JSON.stringify(behaviorDigest((p) => median(p.values), options)));
```

```ts no-run
// After the two processes:
import { compareDigests } from "@mark1russell7/rigor-testkit/behavior";

const comparison = compareDigests(JSON.parse(local), JSON.parse(home));
```

- A digest is JSON data. It keeps the format, the family name, the 32-bit seed, the design, the count and the SHA-256 hash of the stable form of the draws.
- For each draw, the digest keeps `{ "output": hash }`, the SHA-256 hash of the stable form of the value, or `{ "threw": class }`.
- The class of a thrown value is the name of its constructor, for example `RangeError`. A thrown string gives `string`, and `null` gives `null`.
- `compareDigests` refuses two digests of different draws with a `RangeError`: a different family, seed, design, count or hash of the draws.
- The comparison has the counts of `behaviorCheck`. Its `firstDifference` has the index and the two entries of the draw, not the input. `behaviorDraws(options)` gives the input of an index.
- The digest of a list of inputs keeps the hash of the list. Thus the inputs need a stable form.

## A budget of process starts

The entry `@mark1russell7/rigor-testkit/process-starts` counts the process starts of each test file. Each start costs time. On Windows, each start also uses kernel memory that the system does not free. Thus a suite with thousands of starts can stop the computer.

A setup file of the test runner wraps `node:child_process` one time, clears the count before each file and examines the budget after the file:

```ts no-run
// process-starts.setup.ts, in setupFiles of vitest:
import { readFileSync } from "node:fs";
import { afterAll, beforeAll } from "vitest";
import { countProcessStarts, parseStartBudgets, ranInFull, startBudgetBreak } from "@mark1russell7/rigor-testkit/process-starts";

const counts = countProcessStarts();
const source = "test/git-starts.json";
const budgets = parseStartBudgets(readFileSync(source, "utf8"), source);
beforeAll(() => counts.clear());
afterAll((_context, suite) => {
  const options = { source, advice: "Share the fixture repositories.", inFull: ranInFull(suite.tasks) };
  const message = startBudgetBreak(suite.file.name, counts, budgets, options);
  if (message !== undefined) throw new Error(message);
});
```

- The budget file is JSON: `{ "default": 20, "files": { "test/big.test.ts": 60 } }`. A file with no entry gets `default`.
- `startBudgetBreak` counts `git` by default. Give `command` to count another command.
- With `inFull`, a file budget above `budgetOf(count)`, the next multiple of 10 above the count, also breaks. Thus each gain stays held.
- `ranInFull(suite.tasks)` is false for a run with a name filter, `.only`, `.skip` or a failed test. Such a run gives fewer starts, so it does not lower a budget.
- A git start counts under `git-<command>`, for example `git-ls-files`. `startsIn(counts, "git")` gives the sum of each key of git.
- The wrappers also apply to the named imports of `node:child_process`, through `syncBuiltinESMExports`.
- `startsOf(name)` gives the count since the last clear. A test of a helper compares two reads of it.
- `startsReport(rows)` gives one line for each file, the most starts first, and a line of the sums. A global setup prints it at the end of a CI run.
- `traceGitStarts()` counts the git processes through `GIT_TRACE2_EVENT`. So its count also has the starts of a child process and the children of git.
- `startListProblems(files, listed, read)` checks a list of the test files that start processes. A suite can keep these files for CI.

## The files that a test reads

A CI can select the tests of a change from the import graph. The graph does not have the files that a test reads at run time, for example a fixture with a computed name. The entry `@mark1russell7/rigor-testkit/test-inputs` records these files.

- **vitest:** add `@mark1russell7/rigor-testkit/test-inputs/setup` to `setupFiles`, as the first file.
- **`node --test`:** set `NODE_OPTIONS=--import=@mark1russell7/rigor-testkit/test-inputs/child`.

The trace is on only when `CI_TEST_INPUTS` names a folder. Each process of a test then writes one record to that folder:

```json
{ "format": "test-inputs/1", "test": "packages/a/src/a.test.ts", "files": ["packages/a/data/one.json"], "folders": ["packages/a/data"] }
```

- Each path starts at the root of the repository. `CI_TEST_INPUTS_ROOT` sets the root, and its default is `GITHUB_WORKSPACE`.
- `files` has each file that the process read or looked for. A file that does not exist is in the list too, because a new file changes the result.
- `folders` has each folder that the process listed. The root is an empty text.
- A record has no path outside of the root, in `.git` or of an installed package. A linked package of the workspace has its true path.
- A Node.js child of a test writes a record too, with the modules that it loads. A child that a signal stops loses only the reads of its last 200 ms.

The trace does not see these reads:

- the reads of a program that is not Node.js, for example `git` or a shell
- the reads of a child that starts with an environment of its own without `NODE_OPTIONS`
- a module that the test imports in the process of vitest. The import graph has it
- a file that a shared module read for an earlier test file, when `isolate` is `false`. Set `isolate` to `true` for the traced run

Thus a selection adds the trace to the import graph, and it does not replace the graph.

## A plan of the CI jobs of a suite

A runner splits a suite by the count or the hash of its files. Then one job can get the slow files, and the others wait for it. The entry `@mark1russell7/rigor-testkit/test-plan` splits a suite by the measured time of each test:

```ts
import assert from "node:assert/strict";
import { planTests } from "@mark1russell7/rigor-testkit/test-plan";

const tests = [
  { id: "a.test.ts", seconds: 40 },
  { id: "b.test.ts", seconds: 30 },
  { id: "c.test.ts", seconds: 20 },
  { id: "d.test.ts", seconds: 10 },
];

// Two jobs, with the slowest tests first
const plan = planTests(tests, { jobs: 2 });
assert.deepEqual(plan.jobs[0], { index: 1, tests: ["a.test.ts", "d.test.ts"], seconds: 50 });

// The fewest jobs that end in 60 seconds, with an install of 10 seconds in each job
const short = planTests(tests, { limitSeconds: 60, setupSeconds: 10 });
assert.equal(short.jobs.length, 2);
assert.equal(short.limit?.verdict, "held");
```

- The plan is a function of its inputs. Each job makes the plan and reads its own part, so the jobs share no state.
- Each test is in one job. A test with `splitCases` is in each job, and `caseShare` gives each job its cases.
- A test with `alone` holds each worker of its job. The plan counts its time one time for each worker, and it places the test with the most work first.
- A test with no time gets the median of the known times, and the field `unknown` names it.
- `limit.verdict` is `held`, `impossible` or `open`. The verdict `open` shows that the search stopped before it had an answer.
- `limit.tooLong` names each test that is over the limit alone. Make such a test quicker, or split its cases.
- `slowestShare` is the time of the slowest job as a multiple of the mean job.

### The times of the last run

Keep the JSON report of each job. `vitestSeconds` and `playwrightSeconds` read the time of each test file from it, and `joinSeconds` joins the jobs of one run:

```ts no-run
import { joinSeconds, vitestSeconds } from "@mark1russell7/rigor-testkit/test-plan";

const times = joinSeconds(reports.map((report) => vitestSeconds(report, root)));
writeFileSync("test-times.json", JSON.stringify(times));
```

`shardFromEnv(variable)` reads the shard of a job from the environment. `markedCaseShare` gives the cases of the shard, and throws when the file has no mark for its split.

### The plan in vitest

The entry `@mark1russell7/rigor-testkit/test-plan/vitest` gives vitest a sequencer. Then `vitest run --shard=2/8` runs the second job of the plan:

```ts no-run
import { defineConfig } from "vitest/config";
import { planSequencer } from "@mark1russell7/rigor-testkit/test-plan/vitest";

export default defineConfig({
  test: { sequence: { sequencer: planSequencer({ root, workers: 4, factsOf: (path) => ({ seconds: times[path] }) }) } },
});
```

### The plan in Playwright

Playwright has no sequencer. `playwrightArgs` gives the arguments that select the files of one job:

```ts no-run
import { parseShard, planTests, playwrightArgs } from "@mark1russell7/rigor-testkit/test-plan";

const { index, count } = parseShard("2/8");
const { tests } = planTests(files, { jobs: count }).jobs[index - 1];
if (tests.length > 0) spawnSync("playwright", ["test", ...playwrightArgs(tests, root)]);
```

### The tests that a change reaches

`reachOf` joins the [records of the files that a test reads](#the-files-that-a-test-reads) with your import graph. `reachedTests` then selects the tests of a change:

```ts
import assert from "node:assert/strict";
import { reachedTests } from "@mark1russell7/rigor-testkit/test-plan";

const tests = [
  { id: "a.test.ts", files: ["src/a.ts"] },
  { id: "b.test.ts", files: ["src/b.ts"], folders: ["data"] },
  { id: "new.test.ts" },
];

const { run, skipped } = reachedTests(tests, ["data/new.json"], (path) => path === "pnpm-lock.yaml");
assert.deepEqual(run, [{ id: "b.test.ts", because: "data/new.json" }, { id: "new.test.ts" }]);
assert.deepEqual(skipped, ["a.test.ts"]);
```

A test with no `files` always runs, so a missing fact does not skip a test.

## A pool of warm resources

The start of a browser, a server or a container can take longer than the test that uses it. The entry `@mark1russell7/rigor-testkit/warm-pool` starts such a resource one time and gives it to test after test:

```ts
import assert from "node:assert/strict";
import { warmPool } from "@mark1russell7/rigor-testkit/warm-pool";

let starts = 0;
const pool = warmPool({
  name: "store",
  size: 1,
  start: () => ({ id: (starts += 1), rows: [] as string[] }),
  reset: (store) => void (store.rows.length = 0),
});

await pool.use((store) => void store.rows.push("from the first test"));
await pool.use((store) => assert.deepEqual(store.rows, []));
assert.equal(starts, 1);
await pool.stop();
```

- One resource has one user at a time. When each of the `size` resources has a user, the next user waits.
- `check` and `reset` run before each new use. A resource that fails one of them gets a replacement.
- `lease.drop()` ends a resource that a test broke, and `maxUses` ends a resource after that count of uses.
- A failed start gives its error to one user. The next user gets a new start.
- `stop()` ends each resource, and it rejects when the end of one failed.
- `warmPools()` stops a set of pools, the last one first. Thus a server stops before its database.

`warmBrowser`, `warmServer` and `warmContainer` give the parts of three usual resources:

```ts no-run
import { chromium } from "playwright";
import { warmBrowser, warmContainer, warmPools, warmServer } from "@mark1russell7/rigor-testkit/warm-pool";

const pools = warmPools();
const browsers = pools.pool({ name: "chromium", size: 2, ...warmBrowser(() => chromium.launch()) });
const databases = pools.pool({
  name: "postgres",
  ...warmContainer({ image: "postgres:18", port: 5432, env: { POSTGRES_PASSWORD: "test" }, ready: canLogIn }),
});
const servers = pools.pool({ name: "app", ...warmServer({ command: process.execPath, args: ["server.js", "--port", "0"] }) });
```

- A pool lives in one worker, so each worker has its own resources. `workerIndex()` gives the number of the worker, for a name that two workers must not share.
- In vitest, make the pools in a module that the test files import, and set `isolate` to `false`. With `isolate`, each test file gets its own pool.
- Vitest waits at the end of a worker until the open pools stopped. Do not stop a pool in `afterAll`, because the next test file uses it.
- In Playwright, make the pools in a fixture with the scope `worker`, and call `stopAll()` at its end.
- At the `exit` event of the process, the pool ends each server and container that nothing stopped. A signal can end a process with no such event.
- Each container has the label `rigor.warm-pool`. `docker ps --filter label=rigor.warm-pool` finds a container that a process left.

### The telemetry of the plan and of the pool

The two entries use `@opentelemetry/api` when the program has it.

| Signal | The plan | The pool |
|---|---|---|
| Spans | `rigor.test_plan` | `rigor.warm_pool.start` and `rigor.warm_pool.stop` |
| Metrics | `rigor.test_plan.job.duration` | `rigor.warm_pool.leases`, `rigor.warm_pool.start.duration` and `rigor.warm_pool.wait.duration` |
| Log records | A warning for a limit that does not hold | A warning for a resource that does not work, and an error for a failed start or stop |

## The width of a screenshot

Chrome with `--headless=new` keeps a window 500 px wide or more. A picture of `--window-size=390,800` is 390 px wide, but the page has the layout of 500 px. A check of a phone layout then passes on a wrong layout. The entry `@mark1russell7/rigor-testkit/screen` finds this fault:

```ts no-run
import { expectScreenWidth } from "@mark1russell7/rigor-testkit/screen";

const page = await browser.newPage({ viewport: { width: 390, height: 800 } });
await page.goto(url);
const innerWidth = await expectScreenWidth(page, 390);
await page.screenshot({ path: "phone.png" });
```

- `expectScreenWidth(page, width)` reads `innerWidth` in the page. It rejects with a `ScreenWidthError` when the layout has a different width. The page is a `Page` of Playwright or of Puppeteer.
- `screenWidthFaults(shots)` reads a report: the `name`, the `width` and the `innerWidth` of each shot. It gives one line for each fault. A shot with no `innerWidth` is a fault.
- Playwright sets the screen through the device metrics, so its pages do not have the smallest width of 500 px. For the command line of Chrome, open the page in an `iframe` of the asked width.

## The wait for a quiet network

The state `networkidle` of Playwright counts each open request. A page that follows a stream keeps its request open, so `networkidle` does not come. The test then waits its whole time limit. The entry `@mark1russell7/rigor-testkit/network-quiet` leaves the streams out:

```ts no-run
import { watchNetwork } from "@mark1russell7/rigor-testkit/network-quiet";

const network = watchNetwork(page, { ignore: (url) => url.pathname === "/api/follow" });
await page.goto(url);
await network.expectQuiet(20_000);
```

- Call `watchNetwork` before the page loads, so that the watch sees each request.
- The network is quiet after 500 ms with no open request, as in Playwright. The option `quietMs` changes the time.
- `expectQuiet(limitMs)` rejects with a `NetworkBusyError` that names the open requests. `quiet(limitMs)` gives false in its place.
- `open()` gives the addresses of the open requests at each time.
- The option `clock` takes a test clock, for example a clock of `@mark1russell7/algebra/clock`.

## A run on a later day

A suite can pass today and fail on a later day, because a test depends on the day. The entry `@mark1russell7/rigor-testkit/clock-shift` runs the suite as if the day were some days later:

```sh
RIGOR_CLOCK_SHIFT_DAYS=40 NODE_OPTIONS=--import=@mark1russell7/rigor-testkit/clock-shift/setup node --test
```

A mock of `Date` alone gives false failures, because a test compares clocks. So all clocks of each Node.js process move by the same time:

- `Date.now()`, `new Date()` and `performance.timeOrigin`.
- The file times. A `stat` gives the time on the disk plus the shift, and a time that a test sets reads back with no change.
- The dates of git. Each start of git gets the shifted date, and a date of the caller stays.

A fake clock of the test runner replaces this clock, so a test with a fake clock keeps its own time. `clockShiftEnv(days)` gives the environment for a command that a script starts. `shiftClocks(ms)` shifts one process, and gives the function that ends the shift.

## Guards of a test run

The entry `@mark1russell7/rigor-testkit/run-guards` stops the harm that a test does with no failure of its own:

```ts no-run
// guards.setup.ts, in setupFiles of vitest:
import { afterEach, expect } from "vitest";
import { dropExportSettings, refuseFetches } from "@mark1russell7/rigor-testkit/run-guards";

dropExportSettings(); // no telemetry of a test goes to a live collector
const gate = refuseFetches({ refuse: (url) => (url.pathname.endsWith(".gguf") ? "it is a model file" : undefined) });
afterEach(() => expect(gate.take()).toEqual([]));
```

- `refuseFetches` rejects a refused fetch with `RefusedFetchError`, and keeps its URL. The code under test can catch the error, so the hook reads the list.
- `countFlushes` counts each flush of the process to the disk. A limit on this count holds under each load of the computer.
- `limitedTry` ends a try with no answer, writes its last step and starts it again. Use it for work with no limit of its own, for example `page.evaluate` of Playwright.
- `stepTimes` sums the time of each step. Give it to `limitedTry` as `times`, and write `line()` at the end of the file. The line tells which step of a slow test file takes the time.

## The faults of a program

No proxy can stand between a test and a program. The entry `@mark1russell7/rigor-testkit/program-faults` applies a fault plan to the function that replaces the program:

```ts no-run
import { faultPlanOf } from "@mark1russell7/rigor-chaos";
import { faultedProgram } from "@mark1russell7/rigor-testkit/program-faults";

const plan = faultPlanOf([{ connection: 1, direction: "down", at: { frame: 0 }, kind: "answer", status: 502 }]);
const gh = faultedProgram(plan, () => ({ code: 0, stdout: "[]", stderr: "" }));
await gh(["api", "user"]); // the answer
await gh(["api", "user"]); // the exit code 1 and "HTTP 502"
```

- The connection `i` of the plan is the call `i`, from 0. A `delay` and a `stall` wait. A `cut`, a `reset` and an `answer` end the call with a failure.
- The option `failed` gives the failure as the real program writes it.
- A plan with a fault that a whole answer cannot have throws, so a plan does not pass with no fault.

## Flip tests of a gate

A gate that cannot fail holds nothing, and a green run does not show that it can fail. A flip test starts the check of a gate on the clean copy, which must pass. Then it starts the check again with each fault of a stated size. Each fault must turn the check red.

Each fault states the reason that its red run must print. A crash, a failed install or a wrong filter is also red, so a red run with no stated reason does not hold.

The bin `rigor-flip` reads the flips from `flips.json`:

```json
{
  "flips": [
    {
      "gate": "the request timeout",
      "prepare": { "argv": ["pnpm", "build"] },
      "check": { "argv": ["pnpm", "exec", "vitest", "run", "src/timeout.test.ts"] },
      "passes": { "pattern": "Tests +[1-9][0-9]* passed" },
      "faults": [
        {
          "name": "2 times the timeout",
          "edits": [{ "file": "src/timeout.ts", "from": "after(timeoutMs)", "to": "after(timeoutMs * 2)" }],
          "reasons": ["the request passed its limit of 3500 ms"]
        }
      ]
    }
  ]
}
```

- `reasons` and `passes` are literal texts, or `{ "pattern": "..." }` for a regular expression. The runner removes the colors first.
- An edit has `from` and `to`, and `from` occurs one time in the file. The other form has `text`, the full text of the file.
- A fault that is not an edit has a `check` of its own, for example the gate on a copy of its records.
- The runner starts each command with no shell, and puts each changed file back. A stop and an error also put the files back.
- `rigor-flip` exits with 0 when each fault holds, with 1 when one does not, and with 2 for a bad file.

| Verdict | Meaning |
|---|---|
| `holds` | The clean run passed, and the fault turned the check red for the stated reason. |
| `stays-green` | The fault did not fail the check. |
| `other-reason` | The check is red, but its output does not state the reason. |
| `reason-in-clean` | The clean run also states the reason, so the text does not tell red from green. |
| `clean-red` | The clean run failed. |
| `clean-empty` | The clean run does not have the text `passes`, for example because a filter selects no test. |
| `no-read` | A run gave no exit code, the prepare command failed, or the edit did not go in. |

In a test, `runFlip` also takes a function as the check. When the program installs `@opentelemetry/api`, each fault is a span with the name `rigor.flip.fault` and its verdict.

```ts no-run
import { runFlip } from "@mark1russell7/rigor-testkit/flip";

const result = await runFlip({
  gate: "the size budget",
  check: () => sizeCheck(records),
  faults: [{ name: "2 kB over the budget", reasons: [/is \d+ bytes, over/], check: () => sizeCheck(grown(records, 2048)) }],
});
if (!result.holds) throw new Error(JSON.stringify(result.rows));
```

## Git repositories with few git starts

The entry `@mark1russell7/rigor-testkit/git-fixture` makes the git repositories of a test file. One file makes one empty repository with one `git init`. Each other repository copies its `.git` folder.

```ts no-run
import { afterAll, it } from "vitest";
import { gitFixtures } from "@mark1russell7/rigor-testkit/git-fixture";

const repos = gitFixtures("my-rule-");
afterAll(() => repos.remove());

it("reads the files in the index", () => {
  const root = repos.fixture({ "package.json": { name: "a" }, "src/a.ts": "export const a = 1;\n" });
  repos.stageAll(root); // one git start
  // ...
});
```

| Function | It does | Git starts |
|---|---|---|
| `init(root)` | It makes `root` a repository with the branch `main` and no commit. | 1 for the first in a file, then 0 |
| `stageAll(root)` | It puts each file in the index. This is enough for code that reads only `git ls-files`. | 1 |
| `commitAll(root, message)` | It commits each file, for code that reads the history. | 2 |
| `commitOf(root, branch)` | It reads the commit of `HEAD`, of a branch or of a full ref from the files of git, also from `packed-refs`. | 0 |
| `importCommits(root, commits)` | It makes commits as data, as a push of another clone does. It changes no work tree. | 1 |
| `remoteOf(root)` | It makes a bare copy, and sets it as the remote `origin` of `root`. | 0 |
| `copy(root)` | It copies a repository with its work tree, for a case that changes a shared repository. | 0 |
| `shared(key, build)` | It starts `build` one time for each key, and gives each call its own copy. | The starts of one `build` |

- The git of the fixtures has a test identity, no signature and no hooks.
- The code under test starts a git of its own. When it commits, give `gitFixtures(prefix, { config: true })`. Then the config file of each repository has the test identity.
- It removes `GIT_DIR`, `GIT_WORK_TREE`, `GIT_INDEX_FILE` and the other variables of a git hook. Thus a test in a hook writes to the fixture.

## A folder tree with an undo

The entry `@mark1russell7/rigor-testkit/folder-fixture` copies a folder tree one time for a test file. After each test, `undo` puts the tree back to the base. Thus each test starts from the base, and the file copies the tree only one time.

```ts no-run
import { afterAll, afterEach, it } from "vitest";
import { folderFixture } from "@mark1russell7/rigor-testkit/folder-fixture";

const tree = folderFixture("fixtures/repo", { filter: (path) => path !== "node_modules" });
afterEach(() => tree.undo());
afterAll(() => tree.close());

it("writes a file", () => {
  // The test reads and changes the files in tree.root.
});
```

| Function | It does |
|---|---|
| `folderFixture(source, options)` | It copies the tree one time to a new temporary folder, with the modes and the times of the source files. It keeps a base record of each entry. |
| `undo()` | It puts back each file that a test changed or removed, and each removed folder or link. It removes each new entry. It gives the paths and the counts of the work. |
| `counts()` | It gives the counts of the copies, the base entries, the undo calls and the paths that they changed. |
| `close()` | It removes the temporary folder. |

### The rules

- The undo walks the tree, and compares the kind, the size, the modification time and the mode of each entry with the base record.
- A write can keep the size and the time of a file when the base time is less than 2 s before the copy. The base record has a hash of each such file, and the undo compares it.
- With the option `hash: "all"`, the undo compares the hash of each file. Then an undo reads each file of the tree.
- The undo copies only the changed entries from the source. Thus its copy grows with the writes of a test, not with the size of the tree.
- The undo reads the base files from the source. When a source file changed after the copy, the undo throws a `FolderFixtureError` with the fault `source-changed`.
- The tests of one file share the copy. Thus they must not operate in parallel.
- The entry sends the spans `rigor.folder_fixture.copy`, `rigor.folder_fixture.undo` and `rigor.folder_fixture.close`, with metrics and log records. It uses the global OpenTelemetry API when the program has the package `@opentelemetry/api`.

## Temporary folders

The entry `@mark1russell7/rigor-testkit/temp-folders` gives new empty folders. The hook removes them at the end of each test, also of a failed test:

```ts no-run
import { writeFileSync } from "node:fs";
import { afterEach, expect, it } from "vitest";
import { tempFolders } from "@mark1russell7/rigor-testkit/temp-folders";

const temp = tempFolders({ prefix: "my-package-", after: afterEach });

it("reads its settings", () => {
  const file = temp.file("settings.json");
  writeFileSync(file, '{ "rows": 3 }');
  expect(readSettings(file).rows).toBe(3);
});
```

- `folder()` gives the path of a new empty folder. `file(name)` gives the path of a file in a new folder, and it does not make the file.
- The path is the real path. On macOS and Windows, the path of `tmpdir()` can be a link or a short name.
- With no hook, call `removeAll()` yourself. The fixture also works with `node:test`.
- When a folder does not go away, `removeAll()` removes the others first. Then it throws an error that names the folder.
- Make the folders before the children: `const temp = tempFolders(…)`, then `const children = childGroup(…)`. Vitest runs the last hook first, so the children end before their folders go. `node:test` runs the first hook first, so there use the other sequence.

## A wait until a condition holds

The entry `@mark1russell7/rigor-testkit/wait-until` reads a value until it holds. The error at the limit has the last value:

```ts
import assert from "node:assert/strict";
import { WaitTimeoutError, waitUntil } from "@mark1russell7/rigor-testkit/wait-until";

const rows: string[] = [];
setTimeout(() => rows.push("first"), 20);

// The first row, when it is there
assert.equal(await waitUntil(() => rows[0], { what: "the first row" }), "first");

// A condition on the value
const late = waitUntil(() => rows.length, { what: "two rows", accept: (count) => count >= 2, timeoutMs: 50 });
await assert.rejects(late, (error) => error instanceof WaitTimeoutError && error.last === 1);
```

### The rules of the wait

- A read holds when its value is not `false`, `null` or `undefined`. The values `0` and `""` hold. With `accept`, your function decides.
- The limit `timeoutMs` is 5 000 by default, and `pollMs` is 10. The wait reads one more time at the limit.
- An error of a read ends the wait. With `retryErrors: true`, the wait reads again, and the error at the limit has the last error as its cause.
- The wait uses the real time, also when the test installs fake timers after the import. With `clock`, a test clock gives the time.
- For a wait on checks of Vitest, `vi.waitFor` is also good. `waitUntil` adds the last value, and it works in each test framework.

## A clock that a test moves

This package has no clock. `fakeClock` and `fakeWallClock` of [`@mark1russell7/algebra/clock`](https://www.npmjs.com/package/@mark1russell7/algebra) are the clocks of a test. A test moves them with `advance`. The entry `/clock-shift` of this package moves the day of a complete process.

## A fake of fetch

The entry `@mark1russell7/rigor-testkit/fake-fetch` is for a client that gets its `fetch` as a parameter. It gives scripted answers and keeps a record of each call:

```ts
import assert from "node:assert/strict";
import { fakeFetch } from "@mark1russell7/rigor-testkit/fake-fetch";

// The client of the test: it tries one more time after a 503.
const client = async (fetch: (url: string, init?: RequestInit) => Promise<Response>) => {
  const send = () => fetch("https://api.test/rows", { method: "POST", body: "[1]" });
  const first = await send();
  return (first.status === 503 ? await send() : first).json();
};

const fake = fakeFetch([{ status: 503 }, { body: { rows: 1 } }]);
assert.deepEqual(await client(fake.fetch), { rows: 1 });
assert.deepEqual(fake.calls.map((call) => `${call.method} ${call.url} ${call.body}`), ["POST https://api.test/rows [1]", "POST https://api.test/rows [1]"]);
assert.equal(fake.left(), 0);
assert.deepEqual(fake.unanswered, []);
```

### The rules of the fake

- One answer serves each call. A list gives one answer to each call. A function gives the answer from the call and its index.
- An answer has `status`, `headers` and `body`. A body that `Response` takes goes as it is, and each other value goes as JSON. A `Response` is also an answer, and an `Error` rejects the call.
- A call after the end of the list rejects, and `unanswered` keeps it. Check that list, because a client with retries can hide the error.
- `left()` gives the count of the answers that no call got. With `repeatLast: true`, the last answer serves each later call.
- A call rejects when its signal aborts, also while the answer is not ready.
- The scripted server of the entry `/http` tests the bytes on the wire. Use it when the client opens its own connection.

These helpers write no span and no metric. A span of a helper goes into the capture of the test that uses it.

## The outcome of each known fail

A suite can have known fails, for example the faults of other packages. A gate that compares only the names of the failed cells stays green when a known fail gives a different outcome. The entry `@mark1russell7/rigor-testkit/outcome-pins` holds the outcome too. A pin is the outcome of one fail of one report:

```ts
import { holdOutcomePins, pinsFromRuns, pinsOf, type PinReader } from "@mark1russell7/rigor-testkit/outcome-pins";

interface Row { readonly cell: string; readonly got: string; readonly ok: boolean }
const reader: PinReader<Row> = { failed: (row) => !row.ok, line: (row) => row.cell, observation: (row) => row.got };
const run = (id: number, ms: number) => ({
  source: { run: id, date: "2026-12-22" },
  reports: new Map([["cookies", [{ cell: "fetch", got: "no cookie", ok: false }, { cell: "close", got: `closed after ${ms} ms`, ok: false }]]]),
});

const file = pinsFromRuns({ runs: [run(1, 12), run(2, 87)], reader }); // Keep it as a JSON file.
// file.reports.cookies[1].measured is "closed after {ms} ms".
const pins = pinsOf(file);
holdOutcomePins("cookies", [{ cell: "fetch", got: "no cookie", ok: false }, { cell: "close", got: "closed after 5 ms", ok: false }], pins, reader);
// With the outcome "a cookie" for fetch, the call throws an OutcomePinError with the problem "changed".
```

A pin has one of three rules:

- `exact`: the outcome is the text of the pin.
- `measured`: the outcome is a template with a whole number at each mark `{ms}`.
- `one-of`: the outcome is one of the texts of the pin.

The rules `measured` and `one-of` need a reason. `pinSetProblems` gives each fault of the pins, for example two pins of one line.

`pinProblems` gives the problems as records. `changed` is a different outcome, `unpinned` is a fail with no pin, and `gone` is a pin with no fail. A skip rule takes the reports with a prefix out of the gate, and it gives the reason.

`pinsFromRuns` selects the rule of each line from the outcomes of the runs. It keeps an earlier `measured` or `one-of` pin, with its reason, when that pin agrees with the new outcomes. A report that no run has keeps its pins. It throws an error when two fails of one report have one line and different outcomes.

The pins of a report are in memory, one record for each known fail. The entry reads no file and imports no module, so a procedure does not wrap it.

## The map of the rigs and its gap query

The entry `@mark1russell7/rigor-testkit/rigs` holds the map of the rigs of a test program as data. A rig is one tool or suite that runs checks in some cells of a space. The space has named dimensions, for example the environment, the fault and the load.

The values of a dimension can give traits and need traits. A cell can exist only when its values give each trait that its values need. `traitRules` changes the traits into the `forbid` rules of `rigor-generators`, exactly.

`rigCoverage` gives the state of each combination of `t` values that a cell can hold:

- `gated`: a built rig with a gate holds the combination.
- `ungated`: only built rigs with no gate hold the combination.
- `planned`: only planned rigs hold the combination.
- `gap`: no rig holds the combination.

The result also gives the combinations that only one gated rig holds (`single`) and the problems of the map (`rigProblems`). `rigMatrix` gives the states of two dimensions as a grid for a heat map. Each infeasible square names the traits that the pair needs and does not get, in the field `missing`.

```ts
import { RIG_MAP_FORMAT, rigCoverage, type RigMap } from "@mark1russell7/rigor-testkit/rigs";

const map: RigMap = {
  format: RIG_MAP_FORMAT,
  dimensions: { env: ["process", "container", "vm"], fault: ["delay", "loss"] },
  traits: { env: { container: { gives: ["kernel"] }, vm: { gives: ["kernel"] } }, fault: { loss: { needs: ["kernel"] } } },
  rigs: [{ id: "proxy", state: "built", gated: true, cells: [{ env: ["process", "container"], fault: ["delay"] }] }],
};
const coverage = rigCoverage(map);
// coverage.infeasible is 1: no cell holds env=process&fault=loss.
// coverage.gaps holds env=vm&fault=delay, env=container&fault=loss and env=vm&fault=loss.
```

A gate keeps a baseline of the coverage in its repository. `compareCoverage` compares a new coverage with it:

```ts no-run
import { compareCoverage, rigBaseline, rigCoverage } from "@mark1russell7/rigor-testkit/rigs";

const baseline = rigBaseline(rigCoverage(map)); // Keep it as a JSON file.
const change = compareCoverage(baseline, rigCoverage(nextMap));
// change.holds is false for a pair that is worse, a pair that the space lost, or a new gap.
// change.better lists the gains. Write the baseline again to keep them.
```

A repository checks its own file of rig records before a change lands. `checkRigSource` joins the map with the local file in place of the file on main. It gives the problems of the local file only, and the change of the coverage:

```ts no-run
import { checkRigSource, readRigSources } from "@mark1russell7/rigor-testkit/rigs";

const reads = await readRigSources(map, readFromMain);
const check = checkRigSource(map, reads, { source: { repo: "acme/lab", path: "docs/rigs.json" }, text: localText });
// check.holds is false for a problem of the local file, a worse or lost pair, or a new gap.
```

The bin `rigor-rigs` does the same check in CI. It reads the map and the sources from GitHub with `gh`, thus the job gives a token in `GH_TOKEN`:

```sh
npx -p @mark1russell7/rigor-testkit rigor-rigs check --file docs/rigs.json
```

The map and each source are JSON documents, not outputs that grow. The bin reads each one as one text of at most 128 MiB, the output limit of its `gh` call. The raw read of GitHub has a limit of 100 MB, so GitHub refuses a larger file first. An output over the limit stops the check with exit code 1, and the message names the limit. On 2026-12-12, the map of this repository was 4,510 bytes. A procedure does not wrap the bin. A test gives the reads through `runRigs`.

### A second map

A repository can keep a second map with its own dimensions, its own baseline and its own test. For example, wirelab keeps a map of the bug class by the environment. A second map shares the words of `env` with the main map. `sharedWordProblems` gives a problem for each value of a dimension that the other map does not have:

```ts no-run
import { sharedWordProblems } from "@mark1russell7/rigor-testkit/rigs";

const problems = sharedWordProblems(probeMap, mainMap, "env");
// problems is empty when each env value of probeMap is an env value of mainMap.
```

In the rigor repository, `node scripts/rig-map.ts --map <owner>/<name>:<path>` gives the report of a second map, and it does this check.

## A time limit for property tests

A failing property of fast-check shrinks its failure in the same thread. The time-out of vitest cannot stop that loop, so a shrink of a slow property can run until the CI job times out. On 2026-11-08 this made the CI of this repository time out two times, after 15 minutes each.

The time limit of fast-check stops a property between two runs, also in the shrink. In version 4 it is the parameter `interruptAfterTimeLimit`. In version 5 it is only the plugin `fc.interruptAfterTimeLimit`. A stop is a pass by default, and this entry makes it a failed test in both versions.

Add the setup file to the config of vitest:

```ts no-run
// vitest.config.ts
import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    setupFiles: ["@mark1russell7/rigor-testkit/property-limit/setup"],
  },
});
```

Then each `fc.assert` of each test file has a limit of 10 seconds, and a stop gives a failed test with the message `Property interrupted after N tests`. The setup file keeps the other global parameters of fast-check, for example `numRuns`. One call of `fc.assert` can have its own limit:

- With fast-check 4, its parameter `interruptAfterTimeLimit` replaces the global limit.
- With fast-check 5, give it `noGlobalPlugins: true` and the plugin `fc.interruptAfterTimeLimit`.

| Name | What it does |
| --- | --- |
| `RIGOR_PROPERTY_TIME_LIMIT_MS` | The environment variable that sets the limit in milliseconds. The default is 10000. A value that is not a positive integer is an error. |
| `applyPropertyTimeLimit({ limitMs, env })` | Sets the global configuration of fast-check, and gives the limit. The option `limitMs` wins over the environment variable. |
| `propertyTimeLimitMs({ limitMs, env })` | Gives the limit with no side effect. |

A call of `fc.resetConfigureGlobal()` in a test file removes the limit. Call `applyPropertyTimeLimit()` after it.

## New seeds for property tests

A property with a fixed seed draws the same values in each run. It gives the same result on each commit, but it does not find a fault that other values show. A scheduled run with new seeds looks for such a fault, and each pull request keeps the fixed seeds.

Add the setup file to the config of vitest:

```ts no-run
// vitest.config.ts
import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    setupFiles: ["@mark1russell7/rigor-testkit/property-seeds/setup"],
  },
});
```

With no variable, the setup file changes nothing. With `RIGOR_PROPERTY_SEED`, each `fc.assert` of a test file gets a new seed, also when the test fixes its seed:

```sh
RIGOR_PROPERTY_SEED="$GITHUB_RUN_ID" pnpm test
```

A failure prints the run seed and the seed of the property:

```text
Property failed after 3 tests
{ seed: -1204586221, path: "2:1", endOnFailure: true }
...
The seed -1204586221 comes from RIGOR_PROPERTY_SEED="27310482211". Set that variable to repeat this run, or give the property this seed.
```

- The new seed comes from the run seed and from the fixed seed of the property. So the same run seed gives the same values again.
- A call with a `path` repeats one known failure, and it keeps its seed.
- `fc.sample` and `fc.check` keep their seeds.
- The setup file replaces the module `fast-check` for the files that vitest transforms. A package in `node_modules` that starts `fc.assert` keeps its seeds.

| Name | What it does |
| --- | --- |
| `RIGOR_PROPERTY_SEED` | The environment variable that has the run seed, any text. An empty text is no run seed. |
| `propertyRunSeed(env)` | Gives the run seed, or `undefined`. |
| `propertySeed(runSeed, own)` | Gives the seed of one property under a run seed. |
| `withRunSeed(fastCheck, runSeed)` | Gives the module `fast-check` with the new `assert`, for a test runner that is not vitest. |

## The await of each property

From version 5 of `fast-check`, `fc.assert` gives a promise. A test that does not wait for this promise passes before the property fails. The entry `@mark1russell7/rigor-testkit/awaits` reads the source of the tests and finds each such place. It uses the parser of `vitest/node`, so it needs `vitest`, an optional peer dependency.

```ts
import { unawaitedPropertiesOf } from "@mark1russell7/rigor-testkit/awaits";

const test = `import * as fc from "fast-check";
it("holds", () => {
  fc.assert(property);
});`;

unawaitedPropertiesOf({ "src/a.test.ts": test }).lost; // [{ file: "src/a.test.ts", line: 3, text: "fc.assert(property);" }]
```

`unawaitedProperties` reads the files of a folder. A repository holds its properties with one test:

```ts no-run
const { calls, lost } = unawaitedProperties(join(import.meta.dirname, "../.."));
expect(lost).toEqual([]);
expect(calls).toBeGreaterThan(0); // a check that finds no property is not a check
```

- A run is a call of `assert`, `sample`, `statistics`, `asyncModelRun` or `scheduledModelRun` of `fast-check`. The functions `runModel` and `checkRelations` of this package and their async forms are runs too.
- The check knows a run by its import: a default import, a named import, a namespace import, and each new name.
- It follows the promise to the function that waits: a test, a hook, a predicate of `fc.property` or `Promise.all`. A `describe` of `vitest` or `node:test` waits too. An `expect` with `rejects` or `resolves` waits too.
- It follows a helper to each of its callers, also in a different file of the folder. The place of the loss is then the call of the helper.
- The method `.catch()` takes the failure of a property, so the check reports it. `Promise.allSettled` does the same.
- An `await` in a `try` with an empty `catch` is also a loss. A `catch` with code in it is not, because that code can read the failure.
- The option `waiters` names your functions that wait for their callback, for example `withDatabase`. The check reports a property in the callback of each other function.
- It follows a function that an object holds, when the code has the fields of the object: `await laws.holds()`. The object can also be the last result of a function: `await makeLaws().holds()`. It reports a member of a class, and a field that no code reads by its name.
- It follows a function in a list, when the code has the elements of the list: `for (const row of rows) await row.run()`. It follows `for … of` and the methods that give one element to a function, for example `rows.map(async (row) => row.run())`. It also follows the rows of `it.each(rows)`, an index, and a pattern of a list, for example `[name, run]` or `[first, ...others]`. When a row of `it.each` is a list, each parameter gets its own element. It follows the result of `at`, `filter`, `find`, `findLast`, `slice`, `toReversed` and `toSorted`. The elements of `ps.map((p) => ({ run }))` are in the code too. They share one function, so a read of one element is a read of all.
- It follows a list that is an argument of a function to the reads of its parameter: `await runAll(rows)`. The argument can also be one row, or an object with the list. It does not follow an argument after a spread, a rest parameter, or a call through a parameter.
- It does not follow `reduce`, `rows.entries()`, a pattern in a pattern, or a callback with a name, for example `rows.map(one)`. When a different read of the list waits, it gives no finding for a read that it does not follow.
- It follows an import by the name of a package, when the `package.json` of this package is in the folder. The record of `unawaitedPropertiesOf` takes each `package.json` by its path.
- It follows `then` with two functions when the second function can read the failure. An empty function drops the failure, so the check reports it. It also reports a function that is not in the read files.

## The CPU time of each test

The entry `@mark1russell7/rigor-testkit/test-cpu` compares the CPU time of each test with its timeout on a slow computer. A test that takes 1 s of CPU time in CI can take 11 s on a slow computer. Then it fails at the 5 s timeout of vitest.

The measure is CPU time, not wall time. Thus a test that waits on a timer does not count its wait.

Add the setup file and the reporter to the config of vitest:

```ts no-run
// vitest.config.ts
import { defineConfig } from "vitest/config";
import { TestCpuReporter } from "@mark1russell7/rigor-testkit/test-cpu";

export default defineConfig({
  test: {
    setupFiles: ["@mark1russell7/rigor-testkit/test-cpu/setup"],
    reporters: ["default", new TestCpuReporter({ out: "reports/test-cpu.jsonl" })],
  },
});
```

At the end of the run, the reporter prints the tests with the largest share of their timeout. Then it prints each test over its timeout:

```text
test-cpu: CPU records: 2. The need of a test is its CPU time times 11.
test-cpu: the largest shares of the timeout:
test-cpu  138%  CPU 125 ms, need 1375 ms of 1000 ms, wall 120 ms  src/a.test.ts > parses a big file
test-cpu    0%  CPU 0 ms, need 0 ms of 5000 ms, wall 123 ms  src/a.test.ts > waits on a timer
test-cpu: tests over the timeout: 1
test-cpu  138%  CPU 125 ms, need 1375 ms of 1000 ms, wall 120 ms  src/a.test.ts > parses a big file
```

The options of `TestCpuReporter`:

| Option | Default | What it does |
| --- | --- | --- |
| `factor` | 11 | The slow-computer factor. The need of a test is its CPU time times `factor`. The default comes from one measurement: a test took 1 s in CI and 11 s on a slow contributor computer. |
| `fail` | `false` | With `true`, a test over its timeout makes the run fail. The reporter sets `process.exitCode` to 1. |
| `out` | | The path of a JSONL file, from the root of the project. Each line is the verdict on one test with a CPU record. |
| `top` | 5 | The count of tests in the list of the largest shares. |
| `wallShare` | | The largest part of its timeout that the wall time of a test can use, for example 0.5. With it, the reporter also gives a wall verdict on each test that passed. |
| `wallOut` | | The path of a JSONL file for the wall verdicts, from the root of the project. It needs `wallShare`. |

Start with the default `fail: false`. Set `fail` only after the JSONL files of 5 or more CI runs show the spread of the CPU times.

### The wall time of each test

A test that waits on a child process uses little CPU time on its thread. Thus its CPU record is small, but its wall time can be near its timeout. The option `wallShare` compares the wall time of each test that passed with its timeout. It needs no setup file.

```ts no-run
// vitest.config.ts
import { defineConfig } from "vitest/config";
import { TestCpuReporter } from "@mark1russell7/rigor-testkit/test-cpu";

export default defineConfig({
  test: {
    reporters: ["default", new TestCpuReporter({ wallShare: 0.5, fail: process.env.CI !== undefined })],
  },
});
```

With `wallShare: 0.5`, a test is over when it uses more than half of its timeout. Thus CI finds the test before a computer two times slower makes it fail. With no CPU record, the reporter prints only the wall report:

```text
test-wall: tests: 3. A test is over when its wall time uses more than 50% of its timeout.
test-wall: the largest shares of the timeout:
test-wall   62%  wall 3100 ms of 5000 ms  src/a.test.ts > starts a server
test-wall    1%  wall 40 ms of 5000 ms  src/a.test.ts > parses
test-wall: tests over 50% of the timeout: 1
test-wall   62%  wall 3100 ms of 5000 ms  src/a.test.ts > starts a server
```

- The wall time of vitest also holds the `beforeEach` and `afterEach` hooks of the test, and each retry and each repeat. Thus the share is not smaller than the share of the test function.
- The reporter gives no wall verdict on a test that failed or that vitest skipped.
- With `fail`, a test over its limit share sets `process.exitCode` to 1.
- `wallVerdicts(records, limitShare)` and `wallReport(verdicts)` give the verdicts and the lines with no vitest.

### The rules

- The setup file reads `process.threadCpuUsage()` in `beforeEach` and in `afterEach`. It writes the difference into `task.meta`, under `TEST_CPU_META_KEY`.
- With the default `sequence.hooks` of vitest, the CPU time also holds the other `beforeEach` and `afterEach` hooks of the test.
- The CPU time counts only the thread of the test. The work of a child process, of a worker thread or of the thread pool of libuv does not count.
- The setup file does not record a concurrent test. Concurrent tests overlap on one thread, so the CPU time of one test holds the time of the others.
- On Windows, the clock of the thread CPU time has steps of approximately 16 ms. Thus a short test shows 0 ms or 16 ms.
- A test with no timeout of its own gets the `testTimeout` of the config. A timeout of 0 is no timeout. Thus such a test is not over at any time.
- In a browser, and on Node.js before 23.9, the setup file records nothing.
- The entry `/test-cpu` imports only types of vitest, so a config file can import the reporter. The entry `/test-cpu/setup` imports `vitest`.
- With `fail`, the reporter sets `process.exitCode` to 1 at the end of the run. Vitest sets the same code for a failed run, and `vitest run` ends with it.
- A setup file of your own can use `recordTestCpu({ beforeEach, afterEach })` with the hooks of `vitest`.

### The verdicts with no vitest

`cpuVerdicts(records, factor)` gives the verdict on each record: the need (`cpuMs` times `factor`), the share of the timeout and `over`. It has no import of vitest. Thus a script can give verdicts on the JSONL records of many CI runs. `cpuReport(verdicts)` gives the lines of the report.

```ts
import assert from "node:assert/strict";
import { cpuVerdicts } from "@mark1russell7/rigor-testkit/test-cpu";

const [verdict] = cpuVerdicts([{ file: "src/a.test.ts", test: "parses", cpuMs: 1000, wallMs: 1010, timeoutMs: 5000 }], 11);
assert.equal(verdict?.needMs, 11_000);
assert.equal(verdict?.share, 2.2);
assert.equal(verdict?.over, true);
```

## The bytes of one import

The build has one file for each source file, and a bundler drops each file that a user does not import. The table gives the bytes of a bundle with one import, after esbuild with `minify`.

| Import | Build with one file | This build |
| --- | --- | --- |
| `rejects` | 407 | 407 |
| `fencedBlocks` | 563 | 563 |

The two builds give the same bytes for the root entry. Each other part of this package is an entry of its own.

## License

MIT
