import { random } from "@mark1russell7/rigor-generators";
import { describe, expect, it } from "vitest";
import { type JobAaStats, placeNoise } from "./index.ts";

const stat = (name: string, spread: number) => ({ case: name, median: 0, spread, rounds: 12 });

/** This function gives jobs of one place. The spread of each case is its own level times the noise of the place, with a draw for each job. */
function place(name: string, jobs: number, noise: number, seed: string): JobAaStats[] {
  const r = random(seed);
  return Array.from({ length: jobs }, (_, index) => {
    const load = noise * Math.exp(r.next() - 0.5);
    return { job: `${name}-${index}`, cases: [stat("x", 0.01 * load), stat("y", 0.02 * load), stat("z", 0.05 * load)] };
  });
}

describe("placeNoise", () => {
  it("reads narrower for a quiet place, wider for the reverse, and names the cases and the noise of each job", () => {
    const [quiet, shared] = [place("quiet", 8, 1, "a"), place("shared", 8, 4, "b")];
    const read = placeNoise(quiet, shared);
    expect(read).toMatchObject({ outcome: "narrower", reason: null, cases: ["x", "y", "z"] });
    expect(read.ratio?.high).toBeLessThan(1);
    // The noise of a job is the median spread of its cases: the case y.
    expect(read.candidate).toEqual(quiet.map(({ job, cases }) => ({ job, noise: cases[1]?.spread })));
    const back = placeNoise(shared, quiet);
    expect(back.outcome).toBe("wider");
    expect(back.ratio?.estimate).toBeCloseTo(1 / (read.ratio?.estimate ?? 0), 12);
    expect(placeNoise(quiet, shared)).toEqual(read);
  });

  it("gives no read with too few jobs, also when the two places are far apart", () => {
    expect(placeNoise(place("quiet", 4, 1, "a"), place("shared", 8, 9, "b"))).toMatchObject({ outcome: "no read", reason: "too few jobs", ratio: null });
    expect(placeNoise([], [])).toMatchObject({ outcome: "no read", reason: "too few jobs", cases: [] });
    expect(placeNoise(place("quiet", 4, 1, "a"), place("shared", 8, 9, "b"), { minimum: 4 }).outcome).toBe("narrower");
  });

  it("does not let the quiet cases of one place make its noise less", () => {
    const shared = place("shared", 8, 1, "b");
    const padded = place("quiet", 8, 1, "a").map((job) => ({ ...job, cases: [...job.cases, ...["p", "q", "r", "s"].map((name) => stat(name, 0.0001))] }));
    const read = placeNoise(padded, shared);
    expect(read.cases).toEqual(["x", "y", "z"]);
    expect(read).toMatchObject({ outcome: "no read", reason: "the interval holds 1" });
  });

  it("gives no read when a job of the base has no noise", () => {
    const silent = [...place("shared", 6, 1, "b"), { job: "silent", cases: [stat("x", 0), stat("y", 0), stat("z", 0)] }];
    expect(placeNoise(place("quiet", 6, 1, "a"), silent)).toMatchObject({ outcome: "no read", reason: "no noise in the base", ratio: null });
  });

  it("reads a false narrower or wider for few pairs of equal places, and finds a noise of one half", { timeout: 60_000 }, () => {
    const runs = 200;
    const outcomes = (noise: number) => Array.from({ length: runs }, (_, k) => placeNoise(place("one", 8, noise, `one ${k}`), place("two", 8, 1, `two ${k}`)).outcome);
    const equal = outcomes(1);
    const half = outcomes(0.5);
    const share = (list: readonly string[], outcome: string) => list.filter((one) => one === outcome).length / runs;
    // The two sides together have the level 0.05. The limit leaves room for 200 runs: 0.05 plus 3 standard errors is 0.096.
    expect(share(equal, "narrower") + share(equal, "wider")).toBeLessThan(0.096);
    expect(share(half, "narrower")).toBeGreaterThan(0.8);
    expect(share(half, "wider")).toBe(0);
  });

  it("refuses a bad input", () => {
    const [one, two] = [place("one", 5, 1, "a"), place("two", 5, 1, "b")];
    expect(() => placeNoise(one, one)).toThrow("the job one-0 is two times in the input");
    expect(() => placeNoise(one, [...two, { job: "other", cases: [stat("w", 0.1)] }])).toThrow("no case is in each job");
    expect(() => placeNoise(one, [...two, { job: "bad", cases: [stat("x", Number.NaN)] }])).toThrow("the spread of the case x in the job bad");
    expect(() => placeNoise(one, two, { minimum: 1 })).toThrow("the minimum is a whole number of 2 or more, not 1");
    expect(() => placeNoise(one, two, { level: 2 })).toThrow(RangeError);
  });
});
