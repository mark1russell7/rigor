import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { random as seeded } from "@mark1russell7/rigor-generators";
import { describe, expect, it } from "vitest";
import { profileCostLines, profileCosts, readCpuProfile } from "./cpu-profile.js";

/** The nodes of a fixture: the id, the name, the file and the children. */
const node = (id: number, functionName: string, url: string, children: number[] = []): object => ({ id, callFrame: { functionName, scriptId: "1", url, lineNumber: url === "" ? -1 : 9, columnNumber: 0 }, hitCount: 0, children });

// main calls copyAll and addUp. copyAll does its work in a native frame, so its own self time is only 1 ms.
const NODES = [
  node(1, "(root)", "", [2, 3, 4, 10]),
  node(2, "(program)", ""),
  node(3, "(garbage collector)", ""),
  node(4, "main", "file:///app/main.js", [5, 6]),
  node(5, "copyAll", "file:///app/copy.js", [7]),
  node(6, "addUp", "file:///app/main.js"),
  node(7, "structuredClone", "node:internal/worker/js_transferable", [8]),
  node(8, "serialize", "", [9]),
  node(9, "copyAll", "file:///app/copy.js"),
  node(10, "processTicksAndRejections", "node:internal/process/task_queues"),
];
const profileText = (samples: readonly number[], gapsMs: readonly number[], endMs: number): string =>
  JSON.stringify({ nodes: NODES, startTime: 5_000_000, endTime: 5_000_000 + endMs * 1000, samples, timeDeltas: gapsMs.map((ms) => ms * 1000) });

describe("profileCosts", () => {
  // The times of the samples are 0, 1, 21, 24, 25, 27 and 28 ms, and the end is 30 ms.
  const profile = readCpuProfile(profileText([5, 8, 7, 6, 3, 2, 10], [0, 1, 20, 3, 1, 2, 1], 30));

  it("gives the cost of a native frame to the function that calls it", () => {
    const costs = profileCosts(profile);
    expect(costs.functions.map(({ name, selfMs, hiddenMs, totalMs, samples }) => ({ name, selfMs, hiddenMs, totalMs, samples }))).toEqual([
      { name: "copyAll", selfMs: 1, hiddenMs: 23, totalMs: 24, samples: 3 },
      { name: "addUp", selfMs: 1, hiddenMs: 0, totalMs: 1, samples: 1 },
      { name: "main", selfMs: 0, hiddenMs: 0, totalMs: 25, samples: 0 },
    ]);
    expect(costs.functions[0]).toMatchObject({ url: "file:///app/copy.js", line: 10, hidden: [{ name: "structuredClone", ms: 23 }] });
    expect(costs).toMatchObject({ ms: 30, samples: 7, gcMs: 2, programMs: 1, idleMs: 0, restMs: 2 });
  });

  it("reads one window, and counts the part of a sample at its edge", () => {
    const costs = profileCosts(profile, { fromMs: 11, untilMs: 24.5 });
    expect(costs).toMatchObject({ ms: 13.5, samples: 3 });
    expect(costs.functions[0]).toMatchObject({ name: "copyAll", selfMs: 0, hiddenMs: 13 });
    expect(() => profileCosts(profile, { fromMs: 30 })).toThrow(RangeError);
  });

  it("counts a function that calls itself one time, and takes the rule of own code", () => {
    const recursive = readCpuProfile(profileText([9], [0], 4));
    expect(profileCosts(recursive).functions).toMatchObject([{ name: "copyAll", selfMs: 4, totalMs: 4 }, { name: "main", totalMs: 4 }]);
    const costs = profileCosts(profile, { own: (url) => url.endsWith("main.js") });
    expect(costs.functions[0]).toMatchObject({ name: "main", selfMs: 0, hiddenMs: 24, hidden: [{ name: "copyAll", ms: 24 }] });
  });

  it("has parts that add up to the window, for each order of the samples", () => {
    const random = seeded(1225);
    for (let turn = 0; turn < 200; turn += 1) {
      const samples = Array.from({ length: 1 + random.below(20) }, () => 1 + random.below(10));
      const gaps = samples.map((_, i) => (i === 0 ? 0 : random.int(-2, 9)));
      const one = readCpuProfile(profileText(samples, gaps, 200));
      const window = { fromMs: random.range(0, 80), untilMs: random.range(90, 200) };
      const costs = profileCosts(one, window);
      const own = costs.functions.reduce((sum, { selfMs, hiddenMs }) => sum + selfMs + hiddenMs, 0);
      expect(own + costs.gcMs + costs.programMs + costs.idleMs + costs.restMs).toBeCloseTo(costs.ms, 6);
      expect(costs.ms).toBeLessThanOrEqual(window.untilMs - window.fromMs + 1e-9);
      for (const cost of costs.functions) {
        expect(cost.hidden.reduce((sum, { ms }) => sum + ms, 0)).toBeCloseTo(cost.hiddenMs, 6);
        expect(cost.totalMs).toBeGreaterThanOrEqual(cost.selfMs + cost.hiddenMs - 1e-9);
      }
    }
  });

  it("writes lines with the share, the hidden frames and the samples", () => {
    expect(profileCostLines(profileCosts(profile))).toEqual([
      "cpu-profile: 30.0 ms, samples 7, gc 6.7%, program 3.3%, idle 0.0%, rest 6.7%",
      "cpu-profile:  80.0%  self 1.0 ms, hidden 23.0 ms (structuredClone 23.0 ms), samples 3  copyAll copy.js:10",
      "cpu-profile:   3.3%  self 1.0 ms, hidden 0.0 ms, samples 1  addUp main.js:10",
    ]);
  });
});

describe("readCpuProfile", () => {
  it.each([
    ["{}", "nodes is not a list"],
    [JSON.stringify({ nodes: NODES, startTime: 2, endTime: 1 }), "not a window"],
    [JSON.stringify({ nodes: NODES, startTime: 0, endTime: 1, samples: [1], timeDeltas: [] }), "two lists"],
    [JSON.stringify({ nodes: [{ id: 1 }], startTime: 0, endTime: 1, samples: [1], timeDeltas: [0] }), "no callFrame"],
    [profileText([99], [0], 1), "names the node 99"],
  ])("refuses %s", (text, reason) => {
    expect(() => readCpuProfile(text)).toThrow(reason);
  });

  it("reads a profile of Node.js with a cost in a native function", () => {
    const folder = mkdtempSync(join(tmpdir(), "rigor-cpu-profile-"));
    try {
      // The work is a count of calls and not a time, so the test needs no quiet computer. The bound is only an order: more hidden than self.
      writeFileSync(join(folder, "work.mjs"), "const big = Array.from({ length: 20000 }, (_, i) => ({ i }));\nfunction copyAll() { return structuredClone(big); }\nfor (let i = 0; i < 8; i++) copyAll();\n");
      execFileSync(process.execPath, ["--cpu-prof", "--cpu-prof-name=a.cpuprofile", "--cpu-prof-interval=500", "work.mjs"], { cwd: folder });
      const costs = profileCosts(readCpuProfile(readFileSync(join(folder, "a.cpuprofile"), "utf8")), { own: (url) => url.endsWith("work.mjs") });
      const copy = costs.functions.find((one) => one.name === "copyAll");
      expect(copy).toMatchObject({ line: 2, hidden: [{ name: "structuredClone" }] });
      expect(copy?.hiddenMs).toBeGreaterThan(copy?.selfMs ?? Infinity);
    } finally {
      rmSync(folder, { recursive: true, force: true });
    }
  });
});
