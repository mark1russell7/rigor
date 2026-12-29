import * as fc from "fast-check";
import { afterEach, describe, expect, it } from "vitest";
import { logs, metrics, trace } from "@opentelemetry/api";
import { logs as sdk2Logs } from "@opentelemetry/api-logs";
import { BatchLogRecordProcessor, LoggerProvider, SimpleLogRecordProcessor } from "@opentelemetry/sdk-logs";
import { AggregationTemporality, AggregationType, InMemoryMetricExporter, MeterProvider, PeriodicExportingMetricReader } from "@opentelemetry/sdk-metrics";
import { SimpleSpanProcessor, TracerProvider, type SpanProcessor } from "@opentelemetry/sdk-trace";
import { logsApis } from "./logs-api.ts";
import { assertSpansEnded, captureTelemetry, createSpanEndProbe, metricPointsOf, spanEndFaults, type TelemetryCapture } from "./otel.ts";
import type { PropagationCapture } from "./propagation.ts";

/** This function writes one span, one log record and one metric point through the global API. */
const writeOneOfEach = (): void => {
  trace.getTracer("test").startActiveSpan("work", (span) => span.end());
  logs.getLogger("test").emit({ body: "a log" });
  metrics.getMeter("test").createCounter("calls").add(1, { route: "/a" });
};

/** This function gives the names of the records in the capture. */
const recordsOf = async (capture: TelemetryCapture) => ({
  spans: (await capture.spans()).map((span) => span.name),
  logs: (await capture.logRecords()).map((record) => record.body),
  metrics: await capture.metricPoints(),
});

let cleanup: (() => Promise<void>) | undefined;

afterEach(async () => {
  await cleanup?.();
  cleanup = undefined;
});

describe("captureTelemetry with the providers of the capture", () => {
  it("gets a span, a log record and a metric point, and reset() removes all three", async () => {
    const capture = captureTelemetry();
    const unregister = capture.register();
    cleanup = async () => {
      unregister();
      await capture.shutdown();
    };

    writeOneOfEach();
    expect(await recordsOf(capture)).toEqual({
      spans: ["work"],
      logs: ["a log"],
      metrics: [{ name: "calls", attributes: { route: "/a" }, type: "sum", value: 1 }],
    });

    writeOneOfEach();
    await capture.reset();
    expect(await recordsOf(capture)).toEqual({ spans: [], logs: [], metrics: [] });
  });

  it("runs the processors of the program before the processor of the capture", async () => {
    const tagging: SpanProcessor = {
      onStart: (span) => span.setAttribute("tagged", true),
      onEnd() {},
      forceFlush: () => Promise.resolve(),
      shutdown: () => Promise.resolve(),
    };
    const capture = captureTelemetry({ spanProcessors: [tagging], views: [{ instrumentName: "calls", attributesProcessors: [{ process: () => ({}) }] }] });
    cleanup = () => capture.shutdown();

    capture.tracerProvider.getTracer("test").startSpan("work").end();
    capture.meterProvider.getMeter("test").createCounter("calls").add(1, { route: "/a" });

    expect((await capture.spans())[0]?.attributes).toEqual({ tagged: true });
    expect(await capture.metricPoints()).toEqual([{ name: "calls", attributes: {}, type: "sum", value: 1 }]);
  });

  it("gives each metric point one time: a collection removes the points that it gives", async () => {
    const capture = captureTelemetry();
    cleanup = () => capture.shutdown();
    const counter = capture.meterProvider.getMeter("test").createCounter("calls");

    counter.add(1);
    expect(await capture.metricPoints()).toHaveLength(1);
    expect(await capture.metricPoints()).toEqual([]);
  });

  it("sets its logger provider in each logs API: a record through either API comes to the capture one time", async () => {
    const capture = captureTelemetry();
    const unregister = capture.register();
    cleanup = async () => {
      unregister();
      await capture.shutdown();
    };

    logs.getLogger("test").emit({ body: "through @opentelemetry/api" });
    sdk2Logs.getLogger("test").emit({ body: "through @opentelemetry/api-logs" });
    const both = ["through @opentelemetry/api", "through @opentelemetry/api-logs"];
    expect((await capture.logRecords()).map((record) => record.body)).toEqual(both);

    // After unregister(), neither API has the provider of the capture
    unregister();
    logs.getLogger("test").emit({ body: "late" });
    sdk2Logs.getLogger("test").emit({ body: "late" });
    expect((await capture.logRecords()).map((record) => record.body)).toEqual(both);
  });

  it("is a capture of the propagation gate", () => {
    const capture: PropagationCapture = captureTelemetry({ sdk: "external" });
    expect(typeof capture.reset).toBe("function");
  });
});

describe("the value of each metric point", () => {
  it("gives the total of a counter and of an up-down counter after the last collection, for each set of attributes", async () => {
    const capture = captureTelemetry();
    cleanup = () => capture.shutdown();
    const meter = capture.meterProvider.getMeter("test");
    const calls = meter.createCounter("calls");
    const open = meter.createUpDownCounter("open");

    calls.add(2, { route: "/a" });
    calls.add(3, { route: "/a" });
    calls.add(1, { route: "/b" });
    open.add(1);
    open.add(-3);
    const first = await capture.metricPoints();
    expect(first).toEqual([
      { name: "calls", attributes: { route: "/a" }, type: "sum", value: 5 },
      { name: "calls", attributes: { route: "/b" }, type: "sum", value: 1 },
      { name: "open", attributes: {}, type: "sum", value: -2 },
    ]);

    calls.add(4, { route: "/a" });
    expect(await capture.metricPoints()).toEqual([{ name: "calls", attributes: { route: "/a" }, type: "sum", value: 4 }]);
  });

  it("gives the last value of a gauge, and the value of an observable gauge at the collection", async () => {
    const capture = captureTelemetry();
    cleanup = () => capture.shutdown();
    const meter = capture.meterProvider.getMeter("test");
    const level = meter.createGauge("level");
    meter.createObservableGauge("depth").addCallback((result) => result.observe(7, { queue: "a" }));

    level.record(9);
    level.record(2.5);
    expect(await capture.metricPoints()).toEqual([
      { name: "level", attributes: {}, type: "gauge", value: 2.5 },
      { name: "depth", attributes: { queue: "a" }, type: "gauge", value: 7 },
    ]);
  });

  it("gives the points of each collection of an exporter of the program", async () => {
    const exporter = new InMemoryMetricExporter(AggregationTemporality.DELTA);
    const provider = new MeterProvider({ readers: [new PeriodicExportingMetricReader({ exporter, exportIntervalMillis: 3_600_000 })] });
    cleanup = () => provider.shutdown();
    expect(metricPointsOf(exporter.getMetrics())).toEqual([]);
    provider.getMeter("a").createCounter("calls").add(2, { route: "/a" });
    provider.getMeter("b").createGauge("level").record(3);
    await provider.forceFlush();
    provider.getMeter("a").createCounter("calls").add(5, { route: "/b" });
    await provider.forceFlush();
    expect(metricPointsOf(exporter.getMetrics()).filter(({ type }) => type === "sum")).toEqual([
      { name: "calls", attributes: { route: "/a" }, type: "sum", value: 2 },
      { name: "calls", attributes: { route: "/b" }, type: "sum", value: 5 },
    ]);
    expect(metricPointsOf(exporter.getMetrics())).toContainEqual({ name: "level", attributes: {}, type: "gauge", value: 3 });
  });

  it("gives the exponential histogram of a view", async () => {
    const capture = captureTelemetry({ views: [{ instrumentName: "size", aggregation: { type: AggregationType.EXPONENTIAL_HISTOGRAM } }] });
    cleanup = () => capture.shutdown();
    const size = capture.meterProvider.getMeter("test").createHistogram("size");

    for (const value of [0, 1, 4]) size.record(value);
    const [point, ...rest] = await capture.metricPoints();
    expect(rest).toEqual([]);
    expect(point).toMatchObject({ name: "size", type: "exponential-histogram", value: { count: 3, sum: 5, min: 0, max: 4, zeroCount: 1 } });
  });

  it("gives the values of a model: the total of a counter, and the count, the sum and the buckets of a histogram", async () => {
    const boundaries = [10, 20, 50];
    const recordArb = fc.record({ route: fc.constantFrom("/a", "/b"), value: fc.nat({ max: 60 }) });
    await fc.assert(
      fc.asyncProperty(fc.array(fc.array(recordArb, { maxLength: 12 }), { maxLength: 3 }), async (rounds) => {
        const capture = captureTelemetry();
        try {
          const meter = capture.meterProvider.getMeter("test");
          const bytes = meter.createCounter("bytes");
          const time = meter.createHistogram("time", { advice: { explicitBucketBoundaries: boundaries } });
          for (const round of rounds) {
            for (const { route, value } of round) {
              bytes.add(value, { route });
              time.record(value, { route });
            }
            const points = await capture.metricPoints();
            const routes = [...new Set(round.map(({ route }) => route))];
            expect(points).toHaveLength(2 * routes.length);
            for (const route of routes) {
              const values = round.filter((entry) => entry.route === route).map((entry) => entry.value);
              const sum = values.reduce((total, value) => total + value, 0);
              // A bucket holds the values above its lower boundary, up to and with its upper boundary
              const counts = [...boundaries, Number.POSITIVE_INFINITY].map((high, index) => values.filter((value) => value <= high && value > (boundaries[index - 1] ?? -1)).length);
              const at = (name: string) => points.find((point) => point.name === name && point.attributes["route"] === route);
              expect(at("bytes")).toEqual({ name: "bytes", attributes: { route }, type: "sum", value: sum });
              expect(at("time")).toEqual({
                name: "time",
                attributes: { route },
                type: "histogram",
                value: { count: values.length, sum, min: Math.min(...values), max: Math.max(...values), buckets: { boundaries, counts } },
              });
            }
          }
        } finally {
          await capture.shutdown();
        }
      }),
      { seed: 39, numRuns: 100 },
    );
  });
});

describe("captureTelemetry with the SDK of the program under test", () => {
  it("gets the records of the SDK that uses its exporters and its reader, and reset() removes all three", async () => {
    const capture = captureTelemetry({ sdk: "external" });
    // The SDK of the program under test, for example startNodeTelemetry() of otel-ts
    const tracerProvider = new TracerProvider({ spanProcessors: [new SimpleSpanProcessor({ exporter: capture.spanExporter })] });
    const loggerProvider = new LoggerProvider({ processors: [new SimpleLogRecordProcessor({ exporter: capture.logExporter })] });
    const meterProvider = new MeterProvider({ readers: [capture.metricReader] });
    trace.setGlobalTracerProvider(tracerProvider);
    logs.setGlobalLoggerProvider(loggerProvider);
    metrics.setGlobalMeterProvider(meterProvider);
    cleanup = async () => {
      trace.disable();
      logs.disable();
      metrics.disable();
      await Promise.all([tracerProvider.shutdown(), loggerProvider.shutdown(), meterProvider.shutdown()]);
    };

    writeOneOfEach();
    expect(await recordsOf(capture)).toEqual({
      spans: ["work"],
      logs: ["a log"],
      metrics: [{ name: "calls", attributes: { route: "/a" }, type: "sum", value: 1 }],
    });

    writeOneOfEach();
    await capture.reset();
    expect(await recordsOf(capture)).toEqual({ spans: [], logs: [], metrics: [] });
  });

  it("flushes an SDK 2 that sets its logger provider in the logs API of @opentelemetry/api-logs", async () => {
    const capture = captureTelemetry({ sdk: "external" });
    // A batch that does not export by itself: the records come only with the flush of the capture
    const loggerProvider = new LoggerProvider({ processors: [new BatchLogRecordProcessor({ exporter: capture.logExporter, scheduledDelayMillis: 3_600_000 })] });
    sdk2Logs.setGlobalLoggerProvider(loggerProvider);
    cleanup = async () => {
      sdk2Logs.disable();
      await loggerProvider.shutdown();
    };

    sdk2Logs.getLogger("test").emit({ body: "a log" });
    expect(capture.logExporter.getFinishedLogRecords()).toEqual([]);
    expect((await capture.logRecords()).map((record) => record.body)).toEqual(["a log"]);

    sdk2Logs.getLogger("test").emit({ body: "a second log" });
    await capture.reset();
    expect(await capture.logRecords()).toEqual([]);
  });

  it("resets before the SDK starts", async () => {
    const capture = captureTelemetry({ sdk: "external" });
    await expect(capture.reset()).resolves.toBeUndefined();
    expect(await capture.spans()).toEqual([]);
  });
});

describe("the logs APIs", () => {
  const notFound = (): never => {
    throw Object.assign(new Error("Cannot find module"), { code: "MODULE_NOT_FOUND" });
  };

  it("gives the API of @opentelemetry/api, then the API of @opentelemetry/api-logs of the program", () => {
    expect(logsApis()).toEqual([logs, sdk2Logs]);
    expect(logsApis()[1]).toBe(sdk2Logs);
  });

  it("gives only the API of @opentelemetry/api when the program does not install @opentelemetry/api-logs", () => {
    expect(logsApis(notFound)).toEqual([logs]);
  });

  it("gives each other error of the load to the caller", () => {
    const broken = (): never => {
      throw new SyntaxError("Unexpected token");
    };
    expect(() => logsApis(broken)).toThrow(SyntaxError);
  });
});

describe("the probe of the span ends", () => {
  it("names a span with no end, which the exporter never gets", async () => {
    const capture = captureTelemetry();
    cleanup = () => capture.shutdown();
    const tracer = capture.tracerProvider.getTracer("test");

    tracer.startSpan("closed").end();
    const open = tracer.startSpan("open");

    // The class of the bug: the exported spans show nothing of the open span
    expect((await capture.spans()).map((span) => span.name)).toEqual(["closed"]);
    const { traceId, spanId } = open.spanContext();
    expect(spanEndFaults(capture)).toEqual({ open: [{ name: "open", traceId, spanId, endCalls: 0, ended: false }], endedAgain: [] });
    expect(() => assertSpansEnded(capture)).toThrow(`1 span did not end one time:\n- the span "open" (${traceId}-${spanId}) has no end`);

    open.end();
    expect(() => assertSpansEnded(capture)).not.toThrow();
  });

  it("names a span that ends two times, which the SDK drops with only a diag message", async () => {
    const capture = captureTelemetry();
    const unregister = capture.register();
    cleanup = async () => {
      unregister();
      await capture.shutdown();
    };

    trace.getTracer("test").startActiveSpan("twice", (span) => {
      span.end();
      span.end();
    });

    expect((await capture.spans()).map((span) => span.name)).toEqual(["twice"]);
    const [record] = spanEndFaults(capture).endedAgain;
    expect(record).toMatchObject({ name: "twice", endCalls: 2, ended: true });
    expect(() => assertSpansEnded(capture)).toThrow(`1 span did not end one time:\n- the span "twice" (${record?.traceId}-${record?.spanId}) ended 2 times`);
  });

  it("passes when each span ends one time, and reset() removes the records", async () => {
    const capture = captureTelemetry();
    cleanup = () => capture.shutdown();
    const tracer = capture.tracerProvider.getTracer("test");

    tracer.startActiveSpan("outer", (outer) => {
      tracer.startSpan("inner").end();
      outer.end();
    });
    expect(() => assertSpansEnded(capture)).not.toThrow();
    expect(capture.spanEnds.records().map((record) => [record.name, record.endCalls, record.ended])).toEqual([
      ["outer", 1, true],
      ["inner", 1, true],
    ]);

    tracer.startSpan("left open");
    await capture.reset();
    expect(capture.spanEnds.records()).toEqual([]);
    expect(() => assertSpansEnded(capture)).not.toThrow();
  });

  it("works as a span processor of the SDK of the program under test", async () => {
    const capture = captureTelemetry({ sdk: "external" });
    const tracerProvider = new TracerProvider({ spanProcessors: [capture.spanEnds, new SimpleSpanProcessor({ exporter: capture.spanExporter })] });
    cleanup = () => tracerProvider.shutdown();

    tracerProvider.getTracer("test").startSpan("open");
    expect(() => assertSpansEnded(capture)).toThrow(/the span "open" \(\w+-\w+\) has no end/);
  });

  it("names each span whose count of end calls is not one, for each list of counts", async () => {
    await fc.assert(
      fc.property(fc.array(fc.nat({ max: 3 }), { maxLength: 8 }), (counts) => {
        const probe = createSpanEndProbe();
        const tracerProvider = new TracerProvider({ spanProcessors: [probe] });
        const tracer = tracerProvider.getTracer("test");
        counts.forEach((count, index) => {
          const span = tracer.startSpan(`span ${index}`);
          for (let call = 0; call < count; call += 1) span.end();
        });
        const faults = spanEndFaults(probe);
        expect(faults.open.map((record) => record.name)).toEqual(counts.flatMap((count, index) => (count === 0 ? [`span ${index}`] : [])));
        expect(faults.endedAgain.map((record) => [record.name, record.endCalls])).toEqual(counts.flatMap((count, index) => (count > 1 ? [[`span ${index}`, count]] : [])));
        const check = expect(() => assertSpansEnded(probe));
        if (counts.every((count) => count === 1)) check.not.toThrow();
        else check.toThrow(new RegExp(`^${faults.open.length + faults.endedAgain.length} spans? did not end one time:`));
      }),
      { seed: 38, numRuns: 100 },
    );
  });
});
