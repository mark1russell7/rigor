import { execFileSync } from "node:child_process";
import { describe, expect, it } from "vitest";
import { random } from "@mark1russell7/rigor-generators";
import { childLine, freshRun } from "./fresh.ts";
import { type MeasuredRecord, measureFloors, measureReads } from "./index.ts";
import { processMeasures } from "./watch-process.ts";

type Values = Record<string, number>;
const measures = (values: Values) => ({ measures: Object.fromEntries(Object.entries(values).map(([name, value]) => [name, { value, unit: name === "cpu.time" ? "ms" : "B" }])) });
const record = (round: number, a: Values, b: Values, name = "case"): MeasuredRecord => ({ case: name, round, fields: { a: measures(a), b: measures(b) } });

describe("the field measures of a child line", () => {
  it("keeps the measures of a time line in fields, and not in extra", () => {
    const line = { ms: 2, measures: { "cpu.time": { value: 0, unit: "ms" }, misses: { value: 3, unit: "{miss}" } }, other: 1 };
    expect(childLine(JSON.stringify(line))).toEqual({ ms: 2, measures: line.measures, extra: { other: 1 } });
  });

  it("refuses measures with no finite value, no unit or no name", () => {
    for (const bad of ["1", "null", "[]", '{"cpu":1}', '{"cpu":null}', '{"cpu":{"value":1}}', '{"cpu":{"value":"1","unit":"ms"}}', '{"cpu":{"value":1e999,"unit":"ms"}}', '{"cpu":{"value":1,"unit":""}}', '{"":{"value":1,"unit":"ms"}}']) {
      expect(() => childLine(`{"ms":1,"measures":${bad}}`), bad).toThrow(/childLine: the measures are an object of names/);
    }
  });
});

describe("measureFloors", () => {
  const r = random("rigor-bench/measureFloors");
  const aa = Array.from({ length: 40 }, (_, round) => {
    const child = () => ({ "cpu.time": 100 + 3 * r.normal(), "heap.live": 5_000_000 });
    return record(round, child(), child());
  });

  it("gives 2 standard deviations of the differences of each measure", () => {
    const [cpu, heap] = measureFloors(aa);
    expect(cpu).toMatchObject({ case: "case", measure: "cpu.time", unit: "ms", rounds: 40 });
    // The difference of two values with the standard deviation 3 has 3 * sqrt(2) = 4.24.
    expect(cpu!.floor! / (2 * 3 * Math.SQRT2)).toBeCloseTo(1, 0);
    expect(cpu!.level).toBeGreaterThan(98);
    expect(cpu!.level).toBeLessThan(102);
    expect(heap).toEqual({ case: "case", measure: "heap.live", unit: "B", rounds: 40, level: 5_000_000, bias: 0, floor: 0 });
    expect(measureFloors(aa, 3)[0]!.floor).toBeCloseTo(1.5 * cpu!.floor!, 10);
  });

  it("gives no floor for fewer than 5 rounds, and it counts only the rounds with the two values", () => {
    const some = aa.slice(0, 5).map((each, i) => (i === 0 ? record(0, { "cpu.time": 1 }, {}) : each));
    expect(measureFloors(some)[0]).toMatchObject({ measure: "cpu.time", rounds: 4, floor: null });
    expect(measureFloors([{ case: "case", round: 0 }])).toEqual([]);
  });

  it("refuses two units, two records of one round and a bad k", () => {
    const other: MeasuredRecord = { case: "case", round: 99, fields: { a: { measures: { "cpu.time": { value: 1, unit: "s" } } }, b: { measures: { "cpu.time": { value: 1, unit: "s" } } } } };
    expect(() => measureFloors([...aa, other])).toThrow('the measure "cpu.time" of the case "case" has the units ms and s');
    expect(() => measureFloors([...aa, aa[0]!])).toThrow("has 2 records of the round 0");
    expect(() => measureFloors(aa, 0)).toThrow("k is a finite number above 0");
  });
});

describe("measureReads", () => {
  const aa = [1, -1, 2, -2, 0].map((d, round) => record(round, { "cpu.time": 100, "heap.live": 10 }, { "cpu.time": 100 + d, "heap.live": 10 }));
  const floors = measureFloors(aa);
  const read = (cpu: number, heap: number) => measureReads([0, 1, 2].map((round) => record(round, { "cpu.time": 100, "heap.live": 10 }, { "cpu.time": cpu, "heap.live": heap })), floors);

  it("gives a state only for a difference past the floor", () => {
    // The standard deviation of the differences is sqrt(2.5), so the floor is 3.16.
    expect(floors[0]!.floor).toBeCloseTo(2 * Math.sqrt(2.5), 12);
    expect(read(103, 10).map((each) => each.state)).toEqual(["noise", "noise"]);
    expect(read(104, 9).map((each) => each.state)).toEqual(["more", "less"]);
    expect(read(96, 11)[0]).toMatchObject({ a: 100, b: 96, difference: -4, rounds: 3, state: "less" });
  });

  it("gives no state with no floor, and refuses a floor in another unit", () => {
    const other = [record(0, { "cpu.time": 1 }, { "cpu.time": 2 }, "other")];
    expect(measureReads(other, floors)[0]).toMatchObject({ floor: null, state: "no-floor" });
    expect(measureReads(aa, measureFloors(aa.slice(0, 4)))[0]!.state).toBe("no-floor");
    expect(() => measureReads(aa, [{ ...floors[0]!, unit: "s" }])).toThrow("has the units ms and s");
  });
});

describe("the measures of a process", () => {
  it("gives the CPU time of the watch, and no live heap when no full collection ran", () => {
    let cpu = { user: 1000, system: 500 };
    const peaks = { used: 70, live: null as number | null, gc: 1, fullGc: 0, gcMs: 1.25, limit: 100 };
    const watch = processMeasures({ cpu: () => cpu, heap: { stop: () => peaks }, peak: () => 90 });
    cpu = { user: 4000, system: 1500 };
    expect(watch.stop()).toEqual({
      "cpu.time": { value: 4, unit: "ms" },
      "gc.time": { value: 1.25, unit: "ms" },
      "heap.peak": { value: 70, unit: "B" },
      "memory.peak": { value: 90, unit: "B" },
    });
    peaks.live = 60;
    expect(watch.stop()["heap.live"]).toEqual({ value: 60, unit: "B" });
  });

  const child = (count: number): string[] => [
    process.execPath,
    "--expose-gc",
    "--input-type=module",
    "-e",
    [
      `const { heapAfterGc, watchProcess } = await import(${JSON.stringify(new URL("./fresh.ts", import.meta.url).href)});`,
      "const watch = watchProcess();",
      `globalThis.keep = Array.from({ length: ${count} }, (_, i) => ({ i, text: 'x' + i }));`,
      "heapAfterGc();",
      "console.log(JSON.stringify({ ms: 1, measures: watch.stop() }));",
    ].join("\n"),
  ];

  it("gives each measure of a real child", () => {
    const [node, ...args] = child(200_000);
    const line = childLine(execFileSync(node!, args, { encoding: "utf8" }));
    if (line.skipped !== undefined) throw new Error("the child skipped");
    const value = (name: string): number => line.measures![name]!.value;
    expect(Object.keys(line.measures!)).toEqual(["cpu.time", "gc.time", "heap.peak", "heap.live", "memory.peak"]);
    expect(value("cpu.time")).toBeGreaterThan(0);
    expect(value("gc.time")).toBeGreaterThan(0);
    expect(value("heap.live")).toBeGreaterThan(200_000 * 16);
    expect(value("heap.peak")).toBeGreaterThanOrEqual(value("heap.live"));
    expect(value("memory.peak")).toBeGreaterThan(value("heap.peak"));
  });

  it("goes from the children of a fresh run to a read of the heap", async () => {
    // Each arm is one child in each round. The candidate holds more objects.
    const run = await freshRun({
      base: { id: "small", command: child(10_000) },
      candidates: [{ id: "large", command: child(60_000) }],
      cases: ["objects"],
      rounds: 5,
      args: () => [],
    });
    const read = measureReads(run.pairs["large"]!, measureFloors(run.pairs["small~aa"]!)).find((each) => each.measure === "heap.live")!;
    expect(read.rounds).toBe(5);
    expect(read.state).toBe("more");
    expect(read.difference).toBeGreaterThan(50_000 * 16);
  }, 60_000);
});
