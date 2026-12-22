/**
 * The measures of the process of a child, for Node only: its CPU time, its garbage collection time, its heap and its memory peak.
 * The child prints them in its line as `measures`.
 */
import type { ChildMeasure, ChildMeasures } from "./child-types.ts";

/** The readings that `watchProcess` starts from. A test gives its own readings. */
export interface ProcessReadings {
  /** This function gives the CPU time of the process from its start, in microseconds. */
  readonly cpu: () => { readonly user: number; readonly system: number };
  /** The watch of the heap: `watchHeap`. */
  readonly heap: { readonly stop: () => { readonly used: number; readonly live: number | null; readonly gcMs: number } };
  /** This function gives the peak of the resident set in bytes. */
  readonly peak: () => number;
}

/** This function gives the measures of a process from its readings. `watchProcess` of the entry `/fresh` starts it with the readings of this process. */
export function processMeasures(readings: ProcessReadings): { readonly stop: () => ChildMeasures } {
  const start = readings.cpu();
  return {
    stop: () => {
      // The CPU time comes first, so it does not include the work of the other readings.
      const end = readings.cpu();
      const heap = readings.heap.stop();
      const bytes = (value: number): ChildMeasure => ({ value, unit: "B" });
      return {
        "cpu.time": { value: (end.user - start.user + (end.system - start.system)) / 1000, unit: "ms" },
        "gc.time": { value: heap.gcMs, unit: "ms" },
        "heap.peak": bytes(heap.used),
        ...(heap.live === null ? {} : { "heap.live": bytes(heap.live) }),
        "memory.peak": bytes(readings.peak()),
      };
    },
  };
}
