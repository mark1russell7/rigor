/**
 * The capture of the entry `/otel` with the parts that a host adds: an async context manager and a propagator.
 *
 * `capture.register()` sets only the three providers. With no context manager, a child span has no parent and a log record has no trace.
 * With no propagator, a call has no `traceparent` header. A test then sees correct code as broken. `startCapture` sets all the parts, and
 * `stop` removes them.
 *
 * The entry uses `@opentelemetry/context-async-hooks` and `@opentelemetry/core`, which are optional peer dependencies.
 */
import { type ContextManager, type TextMapPropagator, context, propagation, trace } from "@opentelemetry/api";
import { AsyncLocalStorageContextManager } from "@opentelemetry/context-async-hooks";
import { CompositePropagator, W3CBaggagePropagator, W3CTraceContextPropagator } from "@opentelemetry/core";
import { type OwnSdkCaptureOptions, type OwnSdkTelemetryCapture, captureTelemetry } from "./otel.ts";

/** The options of `startCapture`. */
export interface ActiveCaptureOptions extends OwnSdkCaptureOptions {
  /** The context manager of the test. The default is an `AsyncLocalStorageContextManager`. */
  readonly contextManager?: ContextManager;
  /** The propagator of the test. The default writes and reads the trace context and the baggage of the W3C. */
  readonly propagator?: TextMapPropagator;
}

/** A capture that is active until the call of `stop`. */
export interface ActiveCapture {
  readonly capture: OwnSdkTelemetryCapture;
  /** This method removes the global parts that `startCapture` set. A test can read the capture after it. A second call does nothing. */
  readonly stop: () => void;
}

/**
 * This function starts a capture with the context manager and the propagator of a host. Call `stop` at the end of the test.
 *
 * The OpenTelemetry API keeps the first global part of each kind and refuses a second one with only a diag message. The capture then
 * stays empty. So this function throws an `Error` when a part is already set, and it changes nothing.
 *
 * ```ts no-run
 * const { capture, stop } = startCapture();
 * afterAll(stop);
 * ```
 */
export function startCapture(options: ActiveCaptureOptions = {}): ActiveCapture {
  const {
    contextManager = new AsyncLocalStorageContextManager(),
    propagator = new CompositePropagator({ propagators: [new W3CTraceContextPropagator(), new W3CBaggagePropagator()] }),
    ...own
  } = options;
  const capture = captureTelemetry(own);
  const undo: (() => void)[] = [];
  const undoAll = (): void => {
    for (const step of undo.splice(0).reverse()) step();
  };
  const set = (part: string, done: boolean, remove: () => void): void => {
    if (done) return void undo.push(remove);
    undoAll();
    throw new Error(`startCapture: a global ${part} is already set, so the capture gets no records. Stop the other SDK or capture first.`);
  };
  set("context manager", context.setGlobalContextManager(contextManager), () => context.disable());
  contextManager.enable();
  set("propagator", propagation.setGlobalPropagator(propagator), () => propagation.disable());
  // The register of the capture does not tell if the API took the tracer provider, so this call asks first.
  set("tracer provider", trace.setGlobalTracerProvider(capture.tracerProvider), () => trace.disable());
  trace.disable();
  undo.pop();
  undo.push(capture.register());
  return { capture, stop: undoAll };
}
