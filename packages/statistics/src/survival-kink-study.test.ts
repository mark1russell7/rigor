// A study of interval methods at a kink (M2-interval-kink). It logs the coverage of each method and gates nothing.
// This file goes away before the merge. The chosen method keeps its own gate in survival-draws.test.ts.
import { random } from "@mark1russell7/rigor-generators";
import { describe, expect, it } from "vitest";
import { normalCdf, normalQuantile } from "./normal.ts";
import { type GreenwoodRead, greenwoodRead, kaplanMeier } from "./survival.ts";
import { survivalBootstrap } from "./survival-draws.ts";
import { wilson } from "./tests.ts";

const last = (chances: readonly number[]): number => chances[chances.length - 1] ?? Number.NaN;
const samples = 300;
const subjects = 150;
const t = 1;
const runs = 1000;
const clamp01 = (x: number): number => Math.min(1, Math.max(0, x));

function readsOf(rate: number, r: ReturnType<typeof random>): GreenwoodRead[] {
  const observations = Array.from({ length: subjects }, () => {
    const event = -Math.log(1 - r.next()) / rate;
    const censor = -Math.log(1 - r.next()) / 0.3;
    return event <= censor ? { time: event } : { time: censor, censored: true };
  });
  const curve = kaplanMeier(observations);
  const reads = curve.steps.filter((step) => step.time < t).map((step) => greenwoodRead(curve, step.time));
  reads.push(greenwoodRead(curve, t));
  return reads.filter((read): read is GreenwoodRead => read !== undefined);
}

type Statistic = (s1: number, s2: number) => number;
type Method = (curves: GreenwoodRead[][], f: Statistic, seed: number) => { low: number; high: number };

const at = (c: readonly (readonly number[])[], k: number): number => last(c[k] ?? []);
const point = (curves: GreenwoodRead[][], k: number): number => (curves[k] ?? []).at(-1)?.chance ?? Number.NaN;

const percentileMethod: Method = (curves, f, seed) => survivalBootstrap(curves, (c) => f(at(c, 0), at(c, 1)), { runs, seed });

// The walk scale of the option rescale.
const walk =
  (s: number): Method =>
  (curves, f, seed) =>
    survivalBootstrap(curves, (c) => f(at(c, 0), at(c, 1)), { runs, seed, rescale: s });

// The chance scale: each drawn chance moves s times as far from its read, then the scaled change reflects (or not) about the estimate.
const chance =
  (s: number, reflect: boolean): Method =>
  (curves, f, seed) => {
    const a0 = point(curves, 0);
    const b0 = point(curves, 1);
    const estimate = f(a0, b0);
    return survivalBootstrap(
      curves,
      (c) => {
        const d = (f(clamp01(a0 + s * (at(c, 0) - a0)), clamp01(b0 + s * (at(c, 1) - b0))) - estimate) / s;
        return reflect ? estimate - d : estimate + d;
      },
      { runs, seed },
    );
  };

// The bias-corrected percentile interval (Efron, 1981). Ties with the estimate count as one half.
const biasCorrected: Method = (curves, f, seed) => {
  const statistic = (c: readonly (readonly number[])[]): number => f(at(c, 0), at(c, 1));
  const estimate = f(point(curves, 0), point(curves, 1));
  const first = survivalBootstrap(curves, statistic, { runs, seed, against: estimate });
  const n = first.finite;
  const atOrBelow = (first.pAbove ?? 1) * (n + 1) - 1;
  const atOrAbove = (first.pBelow ?? 1) * (n + 1) - 1;
  const ties = atOrBelow + atOrAbove - n;
  const below = n - atOrAbove;
  const share = Math.min(1 - 1 / (2 * n), Math.max(1 / (2 * n), (below + ties / 2) / n));
  const z0 = normalQuantile(share);
  const ends: [number, number] = [normalCdf(2 * z0 + normalQuantile(0.025)), normalCdf(2 * z0 + normalQuantile(0.975))];
  return survivalBootstrap(curves, statistic, { runs, seed, ends });
};

const methods: [string, Method][] = [
  ["percentile", percentileMethod],
  ["walk 3.5", walk(3.5)],
  ["chance basic 1", chance(1, true)],
  ["chance basic 2", chance(2, true)],
  ["chance basic 3.5", chance(3.5, true)],
  ["chance percentile 3.5", chance(3.5, false)],
  ["bias-corrected", biasCorrected],
];

function study(name: string, rates: readonly [number, number], f: Statistic): void {
  const r = random(`survival coverage ${rates.join(" ")}`);
  const truth = f(Math.exp(-rates[0] * t), Math.exp(-rates[1] * t));
  const hits = methods.map(() => 0);
  const widths = methods.map(() => 0);
  for (let sample = 0; sample < samples; sample++) {
    // Each sample draws the curves of both rates, as the gate does for its first statistic.
    const curves = [readsOf(rates[0], r), readsOf(rates[1], r)];
    methods.forEach(([, method], j) => {
      const { low, high } = method(curves, f, sample + 1);
      if (low <= truth && truth <= high) hits[j] = (hits[j] ?? 0) + 1;
      widths[j] = (widths[j] ?? 0) + (Math.min(1, high) - Math.max(0, low)) / samples;
    });
  }
  const lines = methods.map(([label], j) => {
    const band = wilson(hits[j] ?? 0, samples);
    return `${name} | ${label} | ${hits[j]} of ${samples} | Wilson ${band.low.toFixed(3)} to ${band.high.toFixed(3)} | mean width ${(widths[j] ?? 0).toFixed(4)}`;
  });
  console.info(`KINK-STUDY\n${lines.join("\n")}`);
  expect(hits.length).toBe(methods.length);
}

describe("a study of interval methods at a kink (M2-interval-kink, logs only)", () => {
  it("the maximum of two equal chances", { timeout: 300_000 }, () => study("max equal", [0.4, 0.4], Math.max));
  it("the maximum of two different chances", { timeout: 300_000 }, () => study("max different", [0.5, 0.9], Math.max));
  it("the capped sum near its cap", { timeout: 300_000 }, () => study("capped sum", [0.5, 0.9], (s1, s2) => Math.min(1, 1 - s1 + (1 - s2))));
});
