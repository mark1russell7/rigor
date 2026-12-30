// Open families of distributions for generated inputs. A family has parameters, and a parameter can be a range.
// A corpus names a point of a family, so a new size distribution does not need a new closed value.
import { type DistributionSpec, type FamilyPoint, pointOf, zipfTotals } from "./families.ts";
import type { Random } from "./random.ts";

export type { DistributionSpec, Param } from "./families.ts";

/** This function gives a gamma sample with the scale 1 (Marsaglia and Tsang, 2000). A shape below 1 uses the boost `U^(1/shape)`. */
function gamma(r: Random, shape: number): number {
  if (shape < 1) {
    const [base, u] = gammaParts(r, shape);
    return base * Math.pow(u, 1 / shape);
  }
  const d = shape - 1 / 3;
  const c = 1 / Math.sqrt(9 * d);
  for (;;) {
    const x = r.normal();
    const v = (1 + c * x) ** 3;
    if (v <= 0) continue;
    if (Math.log(1 - r.next()) < 0.5 * x * x + d - d * v + d * Math.log(v)) return d * v;
  }
}

/** This function gives the two draws of a gamma sample: the sample is `base * u^(1 / shape)`. For a shape of 1 or more, `u` is 1. */
function gammaParts(r: Random, shape: number): [base: number, u: number] {
  return shape < 1 ? [gamma(r, shape + 1), 1 - r.next()] : [gamma(r, shape), 1];
}

/** This function gives a beta sample: the share of the first of two gamma samples in their sum. */
function betaSample(r: Random, a: number, b: number): number {
  const [baseX, uX] = gammaParts(r, a);
  const [baseY, uY] = gammaParts(r, b);
  const x = baseX * Math.pow(uX, 1 / a);
  const y = baseY * Math.pow(uY, 1 / b);
  if (x + y > 0) return x / (x + y);
  // For small shapes, the two samples can be below the smallest double. The difference of their logs then gives the share.
  // The smaller shape goes out of the difference first, so that no term is infinite.
  const least = Math.min(a, b);
  const difference = (Math.log(uY) * (least / b) - Math.log(uX) * (least / a)) / least + Math.log(baseY) - Math.log(baseX);
  return 1 / (1 + Math.exp(difference));
}

/** This function gives the sampler of the ranks from 1 to `n`, with a probability in proportion to `rank^-exponent`. */
function zipfSampler(n: number, exponent: number, r: Random): () => number {
  const totals = zipfTotals(n, exponent);
  const total = totals[n - 1]!;
  return () => {
    const at = r.next() * total;
    let lo = 0;
    let hi = n - 1;
    while (lo < hi) {
      const mid = (lo + hi) >>> 1;
      if (totals[mid]! > at) hi = mid;
      else lo = mid + 1;
    }
    return lo + 1;
  };
}

/**
 * This function gives a sampler of a family. It fixes each parameter once, so a range gives one point of the family.
 * Each call of the sampler gives one number. The same seed and the same spec give the same numbers on one platform.
 *
 * It throws a `RangeError` for an unknown family and for a bad parameter. A `zipf` law has 100,000,000 ranks at most.
 */
export function sampler(spec: DistributionSpec, r: Random): () => number {
  return samplerOf(pointOf(spec, r), r);
}

/** This function gives the sampler of one point of a family. */
function samplerOf(point: FamilyPoint, r: Random): () => number {
  switch (point.family) {
    case "lognormal":
      return () => Math.exp(r.normal(point.mu, point.sigma));
    case "pareto":
      return () => point.scale / Math.pow(1 - r.next(), 1 / point.shape);
    case "zipf":
      return zipfSampler(point.n, point.exponent, r);
    case "beta":
      return () => betaSample(r, point.a, point.b);
    case "mixture": {
      const parts = point.parts.map((part) => samplerOf(part, r));
      return () => parts[r.weighted(point.weights)]!();
    }
    case "recorded":
      return () => r.pick(point.values);
  }
}

/**
 * This function tells if the numbers of a family use `Math.exp`, `Math.log` or `Math.pow`.
 * The result of those functions can change between JavaScript engines. Thus such a family has the same numbers only on one platform.
 */
export function dependsOnLibm(spec: DistributionSpec): boolean {
  if (spec.family === "recorded") return false;
  if (spec.family === "mixture") return spec.parts.some(({ part }) => dependsOnLibm(part));
  return true;
}
