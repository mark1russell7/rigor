/**
 * The capture of the OpenTelemetry SDK for tests. It has in-memory exporters for the spans and the log records.
 * Its metric reader collects only when the test asks. A test reads the records, and `reset()` removes them.
 *
 * The capture works in two modes. With `sdk: "own"` (the default), it makes a tracer provider, a logger provider
 * and a meter provider with the exporters and the reader. With `sdk: "external"`, the program under test starts
 * its own SDK with the exporters and the reader of the capture, for example `startNodeTelemetry()` of otel-ts.
 *
 * The object that `captureTelemetry()` returns is also a `PropagationCapture` of the entry `/propagation`.
 *
 * The probe of the span ends records each span that starts, each call of its `end()` and its end in the SDK. The SDK
 * does not export a span with no end, and it drops a second `end()` with only a diag message. `assertSpansEnded()`
 * names each span of these two kinds.
 *
 * The providers of the capture are the providers of the SDK 3. The capture serves the two logs APIs: the API of
 * `@opentelemetry/api` (1.10 and later, used by the SDK 3) and `@opentelemetry/api-logs` (used by the SDK 2), when the
 * program installs it.
 *
 * @packageDocumentation
 */
import { metrics, trace } from "@opentelemetry/api";
import {
  InMemoryLogRecordExporter,
  LoggerProvider,
  SimpleLogRecordProcessor,
  type LogRecordProcessor,
  type ReadableLogRecord,
} from "@opentelemetry/sdk-logs";
import {
  AggregationTemporality,
  DataPointType,
  MeterProvider,
  MetricReader,
  type ExponentialHistogram,
  type Histogram,
  type MetricData,
  type MetricProducer,
  type ResourceMetrics,
  type ViewOptions,
} from "@opentelemetry/sdk-metrics";
import { InMemorySpanExporter, SimpleSpanProcessor, TracerProvider, type ReadableSpan, type Span, type SpanProcessor } from "@opentelemetry/sdk-trace";
import { LOGS_APIS, registeredLoggerProviders } from "./logs-api.ts";

/** The fields of each metric data point: the name of its metric and its attributes */
interface OtelPointFields {
  readonly name: string;
  readonly attributes: Readonly<Record<string, unknown>>;
}

/** A data point of a counter, an up-down counter or a gauge */
export interface OtelNumberPoint extends OtelPointFields {
  /** `"sum"` is a counter or an up-down counter, and `"gauge"` is a gauge. */
  readonly type: "sum" | "gauge";
  /** For a sum, the total of the changes after the last collection. For a gauge, the last value that it recorded. */
  readonly value: number;
}

/** A data point of a histogram */
export interface OtelHistogramPoint extends OtelPointFields {
  readonly type: "histogram";
  /** The count, the sum, the smallest and largest value, and the buckets of the values after the last collection */
  readonly value: Histogram;
}

/** A data point of a histogram with the exponential aggregation, which a view sets */
export interface OtelExponentialHistogramPoint extends OtelPointFields {
  readonly type: "exponential-histogram";
  /** The count, the sum, the smallest and largest value, and the buckets of the values after the last collection */
  readonly value: ExponentialHistogram;
}

/** A metric data point: the name of its metric, its attributes and its value. The field `type` tells the kind of the value. */
export type OtelMetricPoint = OtelNumberPoint | OtelHistogramPoint | OtelExponentialHistogramPoint;

/** This function gives the points of one metric of the SDK. */
const pointsOf = (metric: MetricData): OtelMetricPoint[] => {
  const { name } = metric.descriptor;
  switch (metric.dataPointType) {
    case DataPointType.SUM:
      return metric.dataPoints.map(({ attributes, value }) => ({ name, attributes, type: "sum", value }));
    case DataPointType.GAUGE:
      return metric.dataPoints.map(({ attributes, value }) => ({ name, attributes, type: "gauge", value }));
    case DataPointType.HISTOGRAM:
      return metric.dataPoints.map(({ attributes, value }) => ({ name, attributes, type: "histogram", value }));
    case DataPointType.EXPONENTIAL_HISTOGRAM:
      return metric.dataPoints.map(({ attributes, value }) => ({ name, attributes, type: "exponential-histogram", value }));
  }
};

/**
 * This function gives each data point of the collections of a metric exporter, in the form of `metricPoints()`. Use it for a
 * program with its own metric exporter. The points are then those after the views of the program.
 *
 * @param collections - The resource metrics, for example from `getMetrics()` of the `InMemoryMetricExporter` of the SDK.
 */
export function metricPointsOf(collections: readonly ResourceMetrics[]): readonly OtelMetricPoint[] {
  return collections.flatMap(({ scopeMetrics }) => scopeMetrics.flatMap(({ metrics }) => metrics.flatMap(pointsOf)));
}

/** The record of one span that the probe of the span ends saw start */
export interface SpanEndRecord {
  readonly name: string;
  readonly traceId: string;
  readonly spanId: string;
  /** The count of the calls of `end()`. The SDK drops each call after the first. */
  readonly endCalls: number;
  /** This field is true after the SDK ended the span and gave it to the processors. */
  readonly ended: boolean;
}

/** A span processor that records each span that starts, each call of its `end()` and its end in the SDK */
export interface SpanEndProbe extends SpanProcessor {
  /** This function gives a copy of the records, in the order of the starts. */
  records(): readonly SpanEndRecord[];
  /** This function removes the records. A span that started before it does not come back. */
  reset(): void;
}

/** The spans that did not end one time */
export interface SpanEndFaults {
  /** The spans with no end. The SDK does not export them. */
  readonly open: readonly SpanEndRecord[];
  /** The spans with more than one call of `end()` */
  readonly endedAgain: readonly SpanEndRecord[];
}

/** A probe of the span ends, or an object that has one, for example a capture */
export type SpanEndSource = SpanEndProbe | { readonly spanEnds: SpanEndProbe };

/** The record of a span that the probe changes */
type MutableSpanEndRecord = { -readonly [K in keyof SpanEndRecord]: SpanEndRecord[K] };

/**
 * This function makes a probe of the span ends. Give it to the tracer provider as a span processor. In `onStart`, the
 * probe puts a counter around the `end()` of the span, because the SDK does not give a second `end()` to `onEnd`.
 */
export function createSpanEndProbe(): SpanEndProbe {
  let records: MutableSpanEndRecord[] = [];
  const bySpan = new WeakMap<object, MutableSpanEndRecord>();
  return {
    onStart(span: Span): void {
      const { traceId, spanId } = span.spanContext();
      const record: MutableSpanEndRecord = { name: span.name, traceId, spanId, endCalls: 0, ended: false };
      records.push(record);
      bySpan.set(span, record);
      const end = span.end;
      span.end = function countedEnd(this: Span, ...args: Parameters<Span["end"]>): void {
        record.endCalls += 1;
        end.apply(this, args);
      };
    },
    onEnd(span: ReadableSpan): void {
      const record = bySpan.get(span);
      if (record === undefined) return;
      record.ended = true;
      // A span whose end() the probe did not count still ended one time
      record.endCalls = Math.max(record.endCalls, 1);
    },
    forceFlush: () => Promise.resolve(),
    shutdown: () => Promise.resolve(),
    records: () => records.map((record) => ({ ...record })),
    reset() {
      records = [];
    },
  };
}

const probeOf = (source: SpanEndSource): SpanEndProbe => ("spanEnds" in source ? source.spanEnds : source);

/** This function gives the spans of a probe or a capture that have no end, and the spans that ended more than one time. */
export function spanEndFaults(source: SpanEndSource): SpanEndFaults {
  const records = probeOf(source).records();
  return { open: records.filter((record) => !record.ended), endedAgain: records.filter((record) => record.endCalls > 1) };
}

/**
 * This function makes sure that each span of a probe or a capture ended one time. It throws an `Error` that names each
 * span with no end and each span that ended more than one time.
 *
 * ```ts no-run
 * const capture = captureTelemetry();
 * capture.tracerProvider.getTracer("test").startSpan("work");
 * assertSpansEnded(capture); // Error: 1 span did not end one time: the span "work" has no end
 * ```
 */
export function assertSpansEnded(source: SpanEndSource): void {
  const { open, endedAgain } = spanEndFaults(source);
  const lines = [
    ...open.map((record) => `- the span "${record.name}" (${record.traceId}-${record.spanId}) has no end`),
    ...endedAgain.map((record) => `- the span "${record.name}" (${record.traceId}-${record.spanId}) ended ${record.endCalls} times`),
  ];
  if (lines.length === 0) return;
  throw new Error(`${lines.length} ${lines.length === 1 ? "span" : "spans"} did not end one time:\n${lines.join("\n")}`);
}

/** The options of `captureTelemetry` when the capture makes the providers */
export interface OwnSdkCaptureOptions {
  /** The capture makes the tracer, logger and meter providers. This is the default. */
  readonly sdk?: "own";
  /** The span processors of the program under test. They run before the processor of the capture. */
  readonly spanProcessors?: readonly SpanProcessor[];
  /** The log record processors of the program under test. They run before the processor of the capture. */
  readonly logProcessors?: readonly LogRecordProcessor[];
  /** The metric views of the meter provider */
  readonly views?: readonly ViewOptions[];
}

/** The options of `captureTelemetry` when the program under test starts the SDK */
export interface ExternalSdkCaptureOptions {
  /** The program under test starts the SDK with the exporters and the reader of the capture. */
  readonly sdk: "external";
}

/** The records of the SDK for a test */
export interface TelemetryCapture {
  /** The exporter of the spans. With `sdk: "external"`, give it to the SDK as its trace exporter. */
  readonly spanExporter: InMemorySpanExporter;
  /** The exporter of the log records. With `sdk: "external"`, give it to the SDK as its log exporter. */
  readonly logExporter: InMemoryLogRecordExporter;
  /**
   * The metric reader. It collects only when the test asks, with the delta temporality. Thus each collection
   * gives the points after the last collection. With `sdk: "external"`, give it to the SDK as a metric reader.
   */
  readonly metricReader: MetricReader;
  /**
   * The probe of the span ends. `assertSpansEnded(capture)` reads it. With `sdk: "external"`, give it to the SDK as a
   * span processor.
   */
  readonly spanEnds: SpanEndProbe;
  /** This function flushes the tracer provider and gives the finished spans. */
  spans(): Promise<readonly ReadableSpan[]>;
  /** This function flushes the logger provider and gives the log records. */
  logRecords(): Promise<readonly ReadableLogRecord[]>;
  /** This function collects the metrics and gives the data points after the last collection, each with its value. */
  metricPoints(): Promise<readonly OtelMetricPoint[]>;
  /** This function removes all spans, log records, metric points and records of the span ends. */
  reset(): Promise<void>;
}

/** The records of the SDK for a test, with the providers that the capture made */
export interface OwnSdkTelemetryCapture extends TelemetryCapture {
  readonly tracerProvider: TracerProvider;
  readonly loggerProvider: LoggerProvider;
  readonly meterProvider: MeterProvider;
  /**
   * This function sets the three providers as the global providers of the OpenTelemetry API. It sets the logger
   * provider in each logs API. The function that it returns removes the global providers.
   */
  register(): () => void;
  /** This function stops the three providers. */
  shutdown(): Promise<void>;
}

/** A metric reader that collects only when the test asks */
class PullMetricReader extends MetricReader {
  /** This field is true after an SDK registers the reader. Before that, the reader cannot collect. */
  bound = false;

  constructor() {
    super({ aggregationTemporalitySelector: () => AggregationTemporality.DELTA });
  }

  override setMetricProducer(producer: MetricProducer): void {
    super.setMetricProducer(producer);
    this.bound = true;
  }

  protected override async onForceFlush(): Promise<void> {}
  protected override async onShutdown(): Promise<void> {}
}

/** This function flushes a provider. For a proxy provider of the global API, it flushes the delegate. */
const flush = async (provider: object): Promise<void> => {
  const real = "getDelegate" in provider && typeof provider.getDelegate === "function" ? (provider.getDelegate() as object) : provider;
  if ("forceFlush" in real && typeof real.forceFlush === "function") await (real.forceFlush as () => Promise<void>).call(real);
};

/**
 * This function makes a capture of the spans, the log records and the metric points of a test.
 *
 * ```ts no-run
 * const capture = captureTelemetry({ spanProcessors: [createContextSpanProcessor()] });
 * const unregister = capture.register();
 * trace.getTracer("test").startActiveSpan("work", (span) => span.end());
 * expect((await capture.spans()).map((span) => span.name)).toEqual(["work"]);
 * ```
 */
export function captureTelemetry(options?: OwnSdkCaptureOptions): OwnSdkTelemetryCapture;
export function captureTelemetry(options: ExternalSdkCaptureOptions): TelemetryCapture;
export function captureTelemetry(options: OwnSdkCaptureOptions | ExternalSdkCaptureOptions = {}): TelemetryCapture | OwnSdkTelemetryCapture {
  const spanExporter = new InMemorySpanExporter();
  const logExporter = new InMemoryLogRecordExporter();
  const metricReader = new PullMetricReader();
  const spanEnds = createSpanEndProbe();

  const metricPoints = async (): Promise<readonly OtelMetricPoint[]> => {
    const { resourceMetrics } = await metricReader.collect();
    return metricPointsOf([resourceMetrics]);
  };

  /** This function removes the records, after a flush of the providers that `flushAll` names. */
  const resetWith = async (flushAll: () => Promise<void>): Promise<void> => {
    await flushAll();
    spanExporter.reset();
    logExporter.reset();
    spanEnds.reset();
    // With the delta temporality, a collection removes the points. A reader that no SDK registered has no points.
    if (metricReader.bound) await metricReader.collect();
  };

  if (options.sdk === "external") {
    const flushLogs = async (): Promise<void> => {
      for (const provider of registeredLoggerProviders()) await flush(provider);
    };
    const flushGlobal = async (): Promise<void> => {
      await flush(trace.getTracerProvider());
      await flushLogs();
    };
    return {
      spanExporter,
      logExporter,
      metricReader,
      spanEnds,
      spans: async () => {
        await flush(trace.getTracerProvider());
        return spanExporter.getFinishedSpans();
      },
      logRecords: async () => {
        await flushLogs();
        return logExporter.getFinishedLogRecords();
      },
      metricPoints,
      reset: () => resetWith(flushGlobal),
    };
  }

  const tracerProvider = new TracerProvider({ spanProcessors: [spanEnds, ...(options.spanProcessors ?? []), new SimpleSpanProcessor({ exporter: spanExporter })] });
  const loggerProvider = new LoggerProvider({ processors: [...(options.logProcessors ?? []), new SimpleLogRecordProcessor({ exporter: logExporter })] });
  const meterProvider = new MeterProvider({ readers: [metricReader], views: [...(options.views ?? [])] });
  const flushOwn = async (): Promise<void> => {
    await tracerProvider.forceFlush();
    await loggerProvider.forceFlush();
  };

  return {
    spanExporter,
    logExporter,
    metricReader,
    spanEnds,
    tracerProvider,
    loggerProvider,
    meterProvider,
    spans: async () => {
      await tracerProvider.forceFlush();
      return spanExporter.getFinishedSpans();
    },
    logRecords: async () => {
      await loggerProvider.forceFlush();
      return logExporter.getFinishedLogRecords();
    },
    metricPoints,
    reset: () => resetWith(flushOwn),
    register() {
      trace.setGlobalTracerProvider(tracerProvider);
      for (const logsApi of LOGS_APIS) logsApi.setGlobalLoggerProvider(loggerProvider);
      metrics.setGlobalMeterProvider(meterProvider);
      return () => {
        trace.disable();
        for (const logsApi of LOGS_APIS) logsApi.disable();
        metrics.disable();
      };
    },
    shutdown: async () => {
      await Promise.all([tracerProvider.shutdown(), loggerProvider.shutdown(), meterProvider.shutdown()]);
    },
  };
}
