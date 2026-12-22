import { random } from "@mark1russell7/rigor-generators";
import { describe, expect, it } from "vitest";
import { type BenchEnv, type FreshOptions, type FreshRecord, type StartChild, freshRun } from "./fresh.ts";
import { type NotSlowerVerdict, notSlowerVerdict } from "./index.ts";

const ENV: BenchEnv = { cpu: "test cpu", cores: 4, os: "linux", arch: "x64", node: "v24.0.0" };
const LOOKS = [12, 24, 48];

/** A start with seeded times: the time of child `k` of a case has a noise from the seed. The head takes `slow` times the base time. */
function seeded(seed: string, slow: Readonly<Record<string, number>>): { start: StartChild; starts: () => number } {
  const draws = new Map<string, ReturnType<typeof random>>();
  let starts = 0;
  return {
    starts: () => starts,
    start: async (argv) => {
      starts += 1;
      const [program, , id] = argv as [string, string, string];
      if (!draws.has(id)) draws.set(id, random(`${seed}/${id}`));
      const ms = (program === "head" ? slow[id]! : 1) * (1 + 0.04 * draws.get(id)!.next());
      return { stdout: JSON.stringify({ ms }), stderr: "", code: 0, signal: null, timedOut: false } as Awaited<ReturnType<StartChild>>;
    },
  };
}

const verdict = (pairs: Readonly<Record<string, readonly FreshRecord[]>>): NotSlowerVerdict =>
  notSlowerVerdict([{ job: "0", candidate: pairs["head"]!, aa: pairs["main~aa"]! }], { margin: 0.05, looks: LOOKS, jobs: 1 });
const decided = (pairs: Readonly<Record<string, readonly FreshRecord[]>>): boolean => verdict(pairs).cases.every((c) => c.outcome !== "cannot decide");

function options(seed: string, slow: Readonly<Record<string, number>>): FreshOptions & { starts: () => number } {
  const { start, starts } = seeded(seed, slow);
  return { base: { id: "main", command: ["main"] }, candidates: [{ id: "head", command: ["head"] }], cases: Object.keys(slow), rounds: 48, env: ENV, start, starts };
}

describe("freshRun with stopAt", () => {
  it.each([
    ["same", { a: 1, b: 1 }, "pass"],
    ["slower", { a: 1, b: 1.4 }, "block"],
  ])("gives the verdict of the full run at the stop look: %s", async (seed, slow, outcome) => {
    const full = await freshRun(options(seed, slow));
    const short = options(seed, slow);
    const stopped = await freshRun({ ...short, stopAt: { looks: LOOKS, decide: decided } });
    expect(verdict(stopped.pairs)).toMatchObject({ outcome });
    expect(verdict(stopped.pairs).cases).toEqual(verdict(full.pairs).cases);
    expect(stopped.stop!.look).toBe(Math.max(...verdict(full.pairs).cases.map((c) => c.look!)));
    expect(stopped.stop).toEqual({ looks: LOOKS, planned: 48, rounds: stopped.stop!.look, look: stopped.stop!.look });
    // The stopped run has the first records of the full run, and it starts only their children.
    expect(stopped.stop!.rounds).toBeLessThan(48);
    expect(stopped.pairs["head"]).toEqual(full.pairs["head"]!.filter((r) => r.round < stopped.stop!.rounds));
    expect(short.starts()).toBe(stopped.stop!.rounds * 2 * 4);
    expect(full).not.toHaveProperty("stop");
  });

  it("goes on while one case has no outcome, and calls the rule only at the looks", async () => {
    // The case b is at the margin, so no look decides it. The case a has its outcome at an early look.
    const near = options("near", { a: 1, b: Math.exp(0.05) });
    const looks: number[] = [];
    const run = await freshRun({
      ...near,
      stopAt: {
        looks: LOOKS,
        decide: (pairs, look) => {
          looks.push(look);
          return decided(pairs);
        },
      },
    });
    expect(looks).toEqual(LOOKS);
    expect(run.stop).toEqual({ looks: LOOKS, planned: 48, rounds: 48 });
    const cases = verdict(run.pairs).cases;
    expect(cases.map((c) => c.outcome)).toEqual(["within", "cannot decide"]);
    expect(cases[0]!.look).toBeLessThan(48);
  });

  it("counts the looks in the rounds of the job, also with a round offset and the order of the arms", async () => {
    const run = await freshRun({ ...options("offset", { a: 1 }), roundOffset: 48, order: "arms", stopAt: { looks: [2, 90], decide: (pairs) => pairs["head"]!.length === 2 } });
    expect(run.stop).toEqual({ looks: [2, 90], planned: 48, rounds: 2, look: 2 });
    expect(run.pairs["head"]!.map((r) => r.round)).toEqual([48, 49]);
  });

  it("refuses looks that are not whole numbers in rising order", async () => {
    for (const looks of [[], [0], [4, 4], [8, 4], [1.5]]) await expect(freshRun({ ...options("bad", { a: 1 }), stopAt: { looks, decide: () => true } })).rejects.toThrow(/looks/);
  });
});
