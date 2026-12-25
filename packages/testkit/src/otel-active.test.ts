import { context, metrics, propagation, trace } from "@opentelemetry/api";
import { AsyncLocalStorageContextManager } from "@opentelemetry/context-async-hooks";
import { afterEach, describe, expect, it, vi } from "vitest";
import { registeredLoggerProviders } from "./logs-api.ts";
import { type ActiveCapture, startCapture } from "./otel-active.ts";
import { captureTelemetry } from "./otel.ts";

const live: ActiveCapture[] = [];
const start = (...args: Parameters<typeof startCapture>): ActiveCapture => {
  const active = startCapture(...args);
  live.push(active);
  return active;
};
afterEach(() => {
  for (const active of live.splice(0)) active.stop();
  trace.disable();
  context.disable();
  propagation.disable();
});

/** This function makes a span with a child after an await, and gives the headers of a call in the child. */
async function work(): Promise<Record<string, string>> {
  const headers: Record<string, string> = {};
  const tracer = trace.getTracer("test");
  const baggage = propagation.createBaggage({ "request.id": { value: "r1" } });
  await context.with(propagation.setBaggage(context.active(), baggage), () =>
    tracer.startActiveSpan("parent", async (parent) => {
      await Promise.resolve();
      tracer.startActiveSpan("child", (child) => {
        propagation.inject(context.active(), headers);
        child.end();
      });
      parent.end();
    }),
  );
  return headers;
}

describe("startCapture", () => {
  it("keeps the parent of a span over an await, and writes the headers of the W3C", async () => {
    const { capture } = start();
    const headers = await work();
    const [child, parent] = await capture.spans();
    expect([child?.name, parent?.name]).toEqual(["child", "parent"]);
    expect(child?.parentSpanContext?.spanId).toBe(parent?.spanContext().spanId);
    expect(headers["traceparent"]).toBe(`00-${child?.spanContext().traceId}-${child?.spanContext().spanId}-01`);
    expect(headers["baggage"]).toBe("request.id=r1");
  });

  it("does what the register of a capture alone does not do", async () => {
    const capture = captureTelemetry();
    const unregister = capture.register();
    try {
      const headers = await work();
      const [child] = await capture.spans();
      expect(child?.parentSpanContext).toBeUndefined();
      expect(headers).toEqual({});
    } finally {
      unregister();
    }
  });

  it("removes each global part at the stop, and the capture stays readable", async () => {
    const { capture, stop } = start();
    trace.getTracer("test").startSpan("before").end();
    stop();
    stop();
    trace.getTracer("test").startSpan("after").end();
    metrics.getMeter("test").createCounter("after").add(1);
    expect((await capture.spans()).map((span) => span.name)).toEqual(["before"]);
    expect(await capture.metricPoints()).toEqual([]);
    expect(registeredLoggerProviders()).toEqual([]);
    expect(await work()).toEqual({});
    // A second capture can start
    start();
    expect((await work())["traceparent"]).toBeDefined();
  });

  it("refuses to start next to a running capture, and the running one goes on", async () => {
    const { capture } = start();
    expect(() => startCapture()).toThrow("a global context manager is already set");
    await work();
    expect(await capture.spans()).toHaveLength(2);
  });

  it("removes its own parts when the program has a tracer provider already", () => {
    const other = captureTelemetry();
    trace.setGlobalTracerProvider(other.tracerProvider);
    expect(() => startCapture()).toThrow("a global tracer provider is already set");
    trace.getTracer("test").startSpan("work").end();
    expect(other.spanExporter.getFinishedSpans().map((span) => span.name)).toEqual(["work"]);
    // The context manager and the propagator are free again
    expect(context.setGlobalContextManager(new AsyncLocalStorageContextManager())).toBe(true);
    expect(propagation.setGlobalPropagator({ inject: () => undefined, extract: (ctx) => ctx, fields: () => [] })).toBe(true);
  });

  it("takes the context manager, the propagator and the options of the capture from the caller", async () => {
    const seen: string[] = [];
    const processor = { onStart: () => undefined, onEnd: (span: { name: string }) => void seen.push(span.name), forceFlush: async () => undefined, shutdown: async () => undefined };
    const contextManager = new AsyncLocalStorageContextManager();
    const enable = vi.spyOn(contextManager, "enable");
    start({ contextManager, propagator: { inject: (_ctx, carrier, setter) => setter.set(carrier, "x-test", "1"), extract: (ctx) => ctx, fields: () => ["x-test"] }, spanProcessors: [processor] });
    expect(await work()).toEqual({ "x-test": "1" });
    expect(seen).toEqual(["child", "parent"]);
    expect(enable).toHaveBeenCalledOnce();
  });
});
