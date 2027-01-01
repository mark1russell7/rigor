import { describe, expect, it } from "vitest";
import { random } from "@mark1russell7/rigor-generators";
import { normalCdf } from "./probability.ts";
import { type SeparableModel, bootstrapSeparable, fitSeparable, heldOutSeparable, rankSeparable } from "./index.ts";

const LINE: SeparableModel<number> = { terms: ["base", "slope"], shapes: [], design: (_, xs) => xs.map((x) => [1, x]) };
const HINGE: SeparableModel<number> = {
  terms: ["base", "slope", "bend"],
  shapes: [{ id: "knee", candidates: [15, 25, 35, 45], min: 10, max: 50 }],
  design: ([knee], xs) => xs.map((x) => [1, x, Math.max(0, x - knee!)]),
};

/** The data of a process with a limit: a value past the limit is a bound at the limit. */
function limited(name: string, limit: number, law: (x: number) => number, noise: number, copies = 8) {
  const r = random(`rigor-statistics/bounds/${name}`);
  const xs = Array.from({ length: 11 * copies }, (_, i) => (i % 11) * 7);
  const truth = xs.map((x) => law(x) + noise * r.normal());
  return { xs, y: truth.map((v) => Math.min(v, limit)), atLeast: truth.map((v) => v > limit) };
}

/** The log-likelihood of a line, written from the definition and not from the code of the fit. */
function likelihood(xs: readonly number[], y: readonly number[], atLeast: readonly boolean[], [base, slope, sigma]: readonly [number, number, number]): number {
  return xs.reduce((sum, x, i) => {
    const z = (base + slope * x - y[i]!) / sigma;
    return sum + (atLeast[i] ? Math.log(normalCdf(z)) : -(z * z) / 2 - Math.log(sigma * Math.sqrt(2 * Math.PI)));
  }, 0);
}

describe("fitSeparable with bounds", () => {
  const data = limited("line", 200, (x) => 100 + 2 * x, 25);

  it("finds the slope that a fit of only the measured points misses", () => {
    expect(data.atLeast.filter(Boolean).length).toBeGreaterThan(20);
    const kept = data.xs.map((_, i) => i).filter((i) => !data.atLeast[i]);
    const without = fitSeparable(LINE, kept.map((i) => data.xs[i]!), kept.map((i) => data.y[i]!))!;
    const fit = fitSeparable(LINE, data.xs, data.y, { atLeast: data.atLeast })!;
    expect(without.coefficients[1]).toBeLessThan(1.7);
    expect(Math.abs(fit.coefficients[1]! - 2)).toBeLessThan(0.2);
    expect(Math.abs(fit.coefficients[0]! - 100)).toBeLessThan(8);
  });

  it("gives the largest likelihood of the definition", () => {
    const fit = fitSeparable(LINE, data.xs, data.y, { atLeast: data.atLeast })!;
    const [base, slope] = fit.coefficients as [number, number];
    // The best sigma for the coefficients of the fit, by a fine list.
    const best = Math.max(...Array.from({ length: 4000 }, (_, i) => likelihood(data.xs, data.y, data.atLeast, [base, slope, 15 + i / 200])));
    const r = random("rigor-statistics/bounds/likelihood");
    for (let i = 0; i < 2000; i++) {
      const size = 10 ** -(i % 4);
      const other = likelihood(data.xs, data.y, data.atLeast, [base + 10 * size * r.normal(), slope + 0.3 * size * r.normal(), 15 + 20 * r.next()]);
      expect(other).toBeLessThanOrEqual(best + 1e-6);
    }
  });

  it("follows the unit of the values", () => {
    const fit = fitSeparable(LINE, data.xs, data.y, { atLeast: data.atLeast })!;
    const bytes = fitSeparable(LINE, data.xs, data.y.map((v) => v * 1e7), { atLeast: data.atLeast })!;
    fit.coefficients.forEach((c, j) => expect(bytes.coefficients[j]! / (c * 1e7)).toBeCloseTo(1, 9));
  });

  it("gives exactly the fit with no option when no point has a bound", () => {
    const none = data.xs.map(() => false);
    expect(fitSeparable(LINE, data.xs, data.y, { atLeast: none })).toEqual(fitSeparable(LINE, data.xs, data.y));
  });

  it("keeps an exact fit that agrees with its bounds", () => {
    const fit = fitSeparable(LINE, [0, 1, 2, 3, 4], [1, 3, 5, 6, 2], { atLeast: [false, false, false, true, true] })!;
    expect(fit.coefficients[0]).toBeCloseTo(1, 12);
    expect(fit.coefficients[1]).toBeCloseTo(2, 12);
    expect(fit.rss).toBeCloseTo(0, 20);
  });

  it("moves an exact fit that is below a bound, also for a bound that is very far", () => {
    for (const bound of [20, 2000]) {
      const fit = fitSeparable(LINE, [0, 1, 2, 3, 4], [1, 3, 5, 7, bound], { atLeast: [false, false, false, false, true] })!;
      expect(fit.coefficients[1]).toBeGreaterThan(2);
      expect(fit.coefficients[1]).toBeLessThan(bound);
    }
  });

  it("finds a knee near the limit", () => {
    // The law is 95 at 35 and 130 at 42. From 49, the values are bounds at 160.
    const bent = limited("hinge", 160, (x) => 40 + x + 4 * Math.max(0, x - 30), 3, 6);
    const fit = fitSeparable(HINGE, bent.xs, bent.y, { atLeast: bent.atLeast })!;
    expect(Math.abs(fit.shapes[0]! - 30)).toBeLessThan(2);
  });

  it("ranks the true model first when each group of loads is held out", () => {
    // The law is 270 at 70, so the last load is a bound at 250.
    const bent = limited("hinge", 250, (x) => 40 + x + 4 * Math.max(0, x - 30), 3, 6);
    const ranks = rankSeparable({ line: LINE, hinge: HINGE }, bent.xs, bent.y, { atLeast: bent.atLeast, groups: bent.xs });
    expect(ranks.map((rank) => rank.id)).toEqual(["hinge", "line"]);
    expect(ranks[0]!.error.missing).toBe(0);
  });

  it("gives a point with a small weight less pull", () => {
    const xs = [0, 1, 2, 3, 4, 4];
    const y = [1, 3.1, 4.9, 7.1, 8.9, 30];
    const atLeast = [false, false, false, false, false, true];
    const slope = (w: number) => fitSeparable(LINE, xs, y, { atLeast, weights: [1, 1, 1, 1, 1, w] })!.coefficients[1]!;
    expect(slope(1e-4)).toBeLessThan(slope(1));
    expect(slope(1e-4)).toBeGreaterThan(1.98);
  });

  it("gives null when the measured points alone do not fix the line", () => {
    expect(fitSeparable(LINE, [0, 1, 2, 3], [1, 2, 3, 4], { atLeast: [false, false, true, true] })).toBeNull();
    expect(fitSeparable(LINE, [0, 1, 2, 3], [1, 2, 3, 4], { atLeast: [true, true, true, true] })).toBeNull();
  });

  it("refuses a list with the wrong length and a value that is not a boolean", () => {
    expect(() => fitSeparable(LINE, [0, 1, 2], [1, 2, 3], { atLeast: [true] })).toThrow("fitSeparable: atLeast has 1 values for 3 points");
    expect(() => heldOutSeparable(LINE, [0, 1, 2], [1, 2, 3], { atLeast: [true, false, 1 as unknown as boolean] })).toThrow("value 2 of atLeast is a boolean, not 1");
  });
});

describe("the held-out residuals and the bootstrap with bounds", () => {
  const data = limited("line", 200, (x) => 100 + 2 * x, 25);

  it("gives the residual 0 to a bound at or below its prediction, and the distance to a bound above it", () => {
    const atLeast = [false, false, false, false, true, true];
    const held = heldOutSeparable(LINE, [0, 1, 2, 3, 4, 5], [1, 3.1, 4.9, 7, 8, 40], { atLeast });
    expect(held.predictions[4]).toBeGreaterThan(8);
    expect(held.residuals[4]).toBe(0);
    expect(held.residuals[5]).toBeCloseTo(40 - held.predictions[5]!, 12);
    expect(held.residuals[5]).toBeGreaterThan(0);
  });

  it("has the true slope in the interval of the bootstrap of whole groups", () => {
    const boot = bootstrapSeparable(LINE, data.xs, data.y, { atLeast: data.atLeast, runs: 300, seed: 7 })!;
    expect(boot.replicates.length).toBe(300);
    expect(boot.intervals[1]!.low).toBeLessThan(2);
    expect(boot.intervals[1]!.high).toBeGreaterThan(2);
    // The fit of only the measured points has its whole interval below the true slope.
    const kept = data.xs.map((_, i) => i).filter((i) => !data.atLeast[i]);
    const without = bootstrapSeparable(LINE, kept.map((i) => data.xs[i]!), kept.map((i) => data.y[i]!), { runs: 300, seed: 7 })!;
    expect(without.intervals[1]!.high).toBeLessThan(2);
  });
});
