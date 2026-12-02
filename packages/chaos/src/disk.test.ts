import { describe, expect, it } from "vitest";
import { random } from "@mark1russell7/rigor-generators";
import { DISK_FAULT_KINDS, DISK_PLAN_FORMAT, DISK_STOP_KINDS, type DiskFault, type DiskPlan, type DiskSpec, checkDiskFault, checkDiskPlan, checkDiskSpec, diskPlan, diskPlanOf } from "./disk.ts";
import { stopPlan } from "./stops.ts";

describe("a disk plan from a spec", () => {
  it("gives the same plan for the same seed, and the plan stays the same after JSON", () => {
    const spec: DiskSpec = { within: { step: 500 }, draws: 12 };
    const plan = diskPlan(spec, "power-cut");
    expect(diskPlan(spec, "power-cut")).toEqual(plan);
    expect(JSON.parse(JSON.stringify(plan))).toEqual(plan);
    expect(plan).toMatchObject({ format: DISK_PLAN_FORMAT, seed: "power-cut" });
    expect(plan.faults).toHaveLength(15);
    expect(diskPlan(spec, "other").faults).not.toEqual(plan.faults);
    expect(checkDiskPlan(plan)).toEqual([]);
  });

  it("puts the faults at the points of the stop plan of the same spec and seed, with lose-unsynced as the default kind", () => {
    for (const within of [{ step: 500 }, { ms: 30_000 }, { step: 4 }]) {
      const faults = diskPlan({ within, draws: 12 }, 7).faults;
      expect(faults.map((fault) => fault.at)).toEqual(stopPlan({ within, draws: 12 }, 7).stops.map((stop) => stop.at));
      expect(new Set(faults.map((fault) => fault.kind))).toEqual(new Set(["lose-unsynced"]));
    }
  });

  it("gives each point when the limit has fewer points than the edges and the draws", () => {
    expect(diskPlan({ within: { step: 5 }, draws: 16 }, 1).faults.map((fault) => fault.at)).toEqual([0, 1, 2, 3, 4].map((step) => ({ step })));
    expect(diskPlan({ within: { ms: 1 }, draws: 0 }, 1).faults).toEqual([{ kind: "lose-unsynced", at: { ms: 0 } }]);
  });

  it("throws a RangeError for a spec with problems", () => {
    expect(() => diskPlan({ within: { step: 0 }, draws: 1 }, 1)).toThrow(RangeError);
    expect(() => diskPlan({ within: { step: 10 }, draws: -1 }, 1)).toThrow(/diskPlan: .*draws/);
    expect(() => diskPlan({ within: { step: 10 }, draws: 1, kinds: ["torn" as never] }, 1)).toThrow(/kinds/);
  });
});

describe("the checks of a disk plan", () => {
  it("finds each problem of a spec", () => {
    expect(checkDiskSpec({ within: { step: 10 }, draws: 2 })).toEqual([]);
    expect(checkDiskSpec({ within: { step: 10 }, draws: 2, kinds: ["lose-unsynced"] })).toEqual([]);
    expect(checkDiskSpec({ within: { ms: 1.5 }, draws: 2 })).toHaveLength(1);
    expect(checkDiskSpec({ within: { frame: 10 } as never, draws: 2 })).toHaveLength(1);
    expect(checkDiskSpec({ within: { step: 10 }, draws: 2.5 })).toHaveLength(1);
    expect(checkDiskSpec({ within: { step: 10 }, draws: 2, kinds: [] })).toEqual([expect.stringMatching(/^The kinds are a list/)]);
    expect(checkDiskSpec({ within: { step: 10 }, draws: 2, kinds: ["power-loss" as never] })).toHaveLength(1);
    expect(checkDiskSpec({ within: { step: 10 }, draws: 2, kinds: ["lose-unsynced", "lose-unsynced"] })).toEqual([expect.stringContaining("Each kind occurs one time")]);
  });

  it("finds each problem of a fault", () => {
    expect(checkDiskFault({ kind: "lose-unsynced", at: { step: 3 } })).toEqual([]);
    expect(checkDiskFault({ kind: "lose-unsynced", at: { ms: 12.5 } })).toEqual([]);
    expect(checkDiskFault({ kind: "lose-unsynced", at: { step: 1.5 } })).toHaveLength(1);
    expect(checkDiskFault({ kind: "lose-unsynced", at: { step: 1, ms: 1 } as never })).toHaveLength(1);
    expect(checkDiskFault({ kind: "SIGKILL" as never, at: { step: 1 } })).toEqual([expect.stringMatching(/^The kind is one of lose-unsynced/)]);
    expect(checkDiskFault({ kind: "torn" as never, at: { step: -1 } })).toHaveLength(2);
    expect(checkDiskFault(null as never)).toEqual(["A disk fault is an object."]);
  });

  it("finds each problem of a plan from a record", () => {
    expect(checkDiskPlan({ format: "rigor-stops/1" as never, seed: null, faults: [] })).toHaveLength(1);
    expect(checkDiskPlan({ format: DISK_PLAN_FORMAT, seed: null, faults: {} as never })).toEqual(["The faults are a list."]);
    for (const plan of [null, undefined, 7, "rigor-disk/1"]) expect(checkDiskPlan(plan as never)).toEqual(["A disk plan is an object."]);
    for (const seed of [7, "power-cut", null]) expect(checkDiskPlan({ format: DISK_PLAN_FORMAT, seed, faults: [] })).toEqual([]);
    for (const seed of [undefined, true, Number.NaN, { value: 7 }]) {
      expect(checkDiskPlan({ format: DISK_PLAN_FORMAT, seed: seed as never, faults: [] })).toEqual([expect.stringMatching(/^The seed is /)]);
    }
    const plan: DiskPlan = {
      format: DISK_PLAN_FORMAT,
      seed: 1,
      faults: [
        { kind: "lose-unsynced", at: { step: 0 } },
        { kind: "lose-unsynced", at: { ms: -1 } },
      ],
    };
    expect(checkDiskPlan(plan)).toEqual([expect.stringMatching(/^The fault 1: The point has one key/)]);
  });
});

describe("a disk plan that a person wrote", () => {
  it("keeps the order of the faults, and has no seed", () => {
    const faults: DiskFault[] = [
      { kind: "lose-unsynced", at: { ms: 1500 } },
      { kind: "lose-unsynced", at: { step: 2 } },
    ];
    expect(diskPlanOf(faults)).toEqual({ format: DISK_PLAN_FORMAT, seed: null, faults });
  });

  it("throws a RangeError for a fault with problems", () => {
    expect(() => diskPlanOf([{ kind: "lose-unsynced", at: { step: 0 } }, { kind: "lose-unsynced", at: { step: 0.5 } }])).toThrow(/diskPlanOf: The fault 1: /);
  });

  it("has the kinds of the family, and two of them stop the process", () => {
    expect(DISK_FAULT_KINDS).toEqual(["lose-unsynced", "torn-write", "fsync-error", "full", "slow"]);
    expect(DISK_STOP_KINDS).toEqual(["lose-unsynced", "torn-write"]);
    expect(DISK_STOP_KINDS.every((kind) => DISK_FAULT_KINDS.includes(kind))).toBe(true);
  });
});

describe("the kinds after a power cut", () => {
  const all = ["lose-unsynced", "torn-write", "fsync-error", "full", "slow"] as const;

  it("gives each point one fault of each kind, with the fields of the kind", () => {
    const plan = diskPlan({ within: { step: 400 }, draws: 6, kinds: all, slowMs: 25 }, "disk");
    expect(checkDiskPlan(plan)).toEqual([]);
    expect(plan.faults).toHaveLength(9 * all.length);
    for (const fault of plan.faults) {
      if (fault.kind === "torn-write") expect(fault.keep * 8).toBe(Math.floor(fault.keep * 8));
      if (fault.kind === "slow") expect(fault.ms).toBe(25);
      if (fault.kind === "fsync-error" || fault.kind === "full" || fault.kind === "lose-unsynced") expect(Object.keys(fault).sort()).toEqual(["at", "kind"]);
    }
    expect(diskPlan({ within: { step: 400 }, draws: 6, kinds: ["slow"] }, 1).faults[0]).toMatchObject({ kind: "slow", ms: 100 });
  });

  it("keeps the points of the default plan when a spec adds kinds, and draws the same parts for the same seed", () => {
    const rng = random("disk-kinds");
    for (let run = 0; run < 200; run += 1) {
      const limit = rng.int(4, 5000);
      const draws = rng.int(0, 20);
      const seed = run % 2 === 0 ? rng.int(-1e9, 1e9) : `seed-${String(rng.int(0, 1e6))}`;
      const within = { step: limit };
      const plain = diskPlan({ within, draws }, seed).faults.map((fault) => fault.at);
      const plan = diskPlan({ within, draws, kinds: all }, seed);
      expect([...new Set(plan.faults.map((fault) => JSON.stringify(fault.at)))]).toEqual(plain.map((at) => JSON.stringify(at)));
      expect(diskPlan({ within, draws, kinds: all }, seed)).toEqual(plan);
      expect(checkDiskPlan(plan)).toEqual([]);
      expect(JSON.parse(JSON.stringify(plan))).toEqual(plan);
    }
  });

  it("draws the parts of torn writes over the eighths", () => {
    const keeps = diskPlan({ within: { step: 100_000 }, draws: 400, kinds: ["torn-write"] }, 9).faults.map((fault) => (fault.kind === "torn-write" ? fault.keep : -1));
    expect(new Set(keeps)).toEqual(new Set([0, 1, 2, 3, 4, 5, 6, 7].map((n) => n / 8)));
  });

  it("finds each problem of the fields of a kind", () => {
    expect(checkDiskFault({ kind: "torn-write", at: { step: 1 }, keep: 0 })).toEqual([]);
    expect(checkDiskFault({ kind: "torn-write", at: { step: 1 }, keep: 0.999 })).toEqual([]);
    for (const keep of [1, -0.1, Number.NaN, "0.5" as never, undefined as never]) {
      expect(checkDiskFault({ kind: "torn-write", at: { step: 1 }, keep })).toEqual([expect.stringMatching(/^The part keep of a torn-write/)]);
    }
    expect(checkDiskFault({ kind: "fsync-error", at: { step: 1 } })).toEqual([]);
    expect(checkDiskFault({ kind: "fsync-error", at: { step: 1 }, keepDirty: true })).toEqual([]);
    expect(checkDiskFault({ kind: "fsync-error", at: { step: 1 }, keepDirty: "yes" as never })).toEqual([expect.stringMatching(/keepDirty/)]);
    expect(checkDiskFault({ kind: "full", at: { ms: 10 } })).toEqual([]);
    expect(checkDiskFault({ kind: "slow", at: { step: 1 }, ms: 1 })).toEqual([]);
    for (const ms of [0, 1.5, -3, undefined as never]) expect(checkDiskFault({ kind: "slow", at: { step: 1 }, ms })).toEqual([expect.stringMatching(/^The time ms of a slow/)]);
    expect(checkDiskSpec({ within: { step: 10 }, draws: 2, kinds: ["slow"], slowMs: 0 })).toEqual([expect.stringMatching(/^The time slowMs/)]);
    expect(() => diskPlanOf([{ kind: "slow", at: { step: 0 }, ms: 0 }])).toThrow(/diskPlanOf: The fault 0: The time ms/);
  });
});
