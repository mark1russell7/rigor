import { describe, expect, it } from "vitest";
import { random } from "@mark1russell7/rigor-generators";
import { fitRoofline, rooflineAt } from "./index.ts";

/** This function gives the loss of the factors a and b on the rows: the sum of the squared log residuals. */
function loss(rows: readonly { y: number; x: number; u: number }[], a: number, b: number): number {
  return rows.reduce((s, r) => s + Math.log(r.y / Math.min(a * r.x, b * r.u)) ** 2, 0);
}

describe("fitRoofline", () => {
  it("gives the factors of exact rows with both limits", () => {
    const rows = [1, 2, 4, 8].flatMap((x) => [10, 40, 160].map((u) => ({ x, u, y: Math.min(25 * x, 1.5 * u) })));
    const fit = fitRoofline(rows);
    expect(fit.a).toBeCloseTo(25, 10);
    expect(fit.b).toBeCloseTo(1.5, 10);
    expect(fit.logRms).toBeCloseTo(0, 10);
    expect(fit.boundByX).toBe(rows.filter((r) => 25 * r.x < 1.5 * r.u).length);
    expect(rooflineAt(fit, 2, 10)).toBeCloseTo(15, 10);
  });

  it("gives Infinity for the factor of a limit that binds no row", () => {
    const fit = fitRoofline([{ x: 1, u: 10, y: 20 }, { x: 2, u: 10, y: 40 }]);
    expect(fit.a).toBeCloseTo(20, 10);
    expect(fit.b).toBe(Infinity);
    expect(fit.boundByX).toBe(2);
  });

  it("has a loss that no point of a grid beats, on rows with noise", () => {
    for (const seed of [1, 2, 3, 4, 5]) {
      const rng = random(seed);
      const rows = Array.from({ length: 17 }, () => {
        const x = 1 + rng.int(1, 4), u = rng.range(10, 130);
        return { x, u, y: Math.min(25 * x, 1.4 * u) * Math.exp(rng.range(-0.3, 0.3)) };
      });
      const fit = fitRoofline(rows);
      const exact = loss(rows, fit.a, fit.b);
      expect(Math.sqrt(exact / rows.length)).toBeCloseTo(fit.logRms, 10);
      let grid = Infinity;
      for (let la = Math.log(5); la < Math.log(100); la += 0.01)
        for (let lb = Math.log(0.3); lb < Math.log(6); lb += 0.01) grid = Math.min(grid, loss(rows, Math.exp(la), Math.exp(lb)));
      expect(exact).toBeLessThanOrEqual(grid + 1e-9);
    }
  });

  it("refuses no rows and a value that is not more than 0", () => {
    expect(() => fitRoofline([])).toThrow(RangeError);
    expect(() => fitRoofline([{ x: 1, u: 0, y: 1 }])).toThrow(/u of row 0/);
    expect(() => fitRoofline([{ x: 1, u: 1, y: Number.NaN }])).toThrow(RangeError);
  });
});
