/**
 * The OpenTelemetry API of the program, for the entries that send telemetry. The package `@opentelemetry/api` is an
 * optional peer dependency, so a program with no such package gets `null`. This module is not an entry of the package.
 */
import { createRequire } from "node:module";
import type { Attributes, Meter, Tracer } from "@opentelemetry/api";

/** The parts of the OpenTelemetry API that the entries use */
export interface OtelApi {
  readonly trace: { getTracer(name: string): Tracer };
  readonly metrics: { getMeter(name: string): Meter };
  readonly logs?: { getLogger(name: string): { emit(record: { severityNumber: number; severityText: string; body: string; attributes: Attributes }): void } };
  readonly SpanStatusCode: { readonly ERROR: number };
}

/**
 * This function gives the OpenTelemetry API, or `null` when the program does not have the package. Any other error of
 * `load` goes to the caller.
 *
 * @internal
 */
export function otelApiOf(load: (id: string) => unknown = createRequire(import.meta.url)): OtelApi | null {
  try {
    return load("@opentelemetry/api") as OtelApi;
  } catch (error) {
    if ((error as { readonly code?: unknown }).code === "MODULE_NOT_FOUND") return null;
    throw error;
  }
}
