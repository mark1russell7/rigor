// The checks of a family and the draws of its parameters. `sampler` and `distributionOf` both read a point of a family from here,
// so the two accept the same specs and draw the parameters in the same order.
import { checkWhole } from "./checks.ts";
import type { Random } from "./random.ts";

/** A parameter of a family: one value, or a range from `min` to `max` that `sampler` draws from once. */
export type Param = number | readonly [min: number, max: number];

/** A family of distributions and its parameters. */
export type DistributionSpec =
  | { readonly family: "lognormal"; readonly mu: Param; readonly sigma: Param }
  | { readonly family: "pareto"; readonly scale: Param; readonly shape: Param }
  | { readonly family: "zipf"; readonly n: number; readonly exponent: Param }
  | { readonly family: "beta"; readonly a: Param; readonly b: Param }
  | { readonly family: "mixture"; readonly parts: readonly { readonly weight: number; readonly part: DistributionSpec }[] }
  | { readonly family: "recorded"; readonly values: readonly number[] };

/** One point of a family: each parameter is a number. */
export type FamilyPoint =
  | { readonly family: "lognormal"; readonly mu: number; readonly sigma: number }
  | { readonly family: "pareto"; readonly scale: number; readonly shape: number }
  | { readonly family: "zipf"; readonly n: number; readonly exponent: number }
  | { readonly family: "beta"; readonly a: number; readonly b: number }
  | { readonly family: "mixture"; readonly weights: readonly number[]; readonly parts: readonly FamilyPoint[] }
  | { readonly family: "recorded"; readonly values: readonly number[] };

/** The names of the families, in the order of `DistributionSpec`. */
export const FAMILIES: readonly DistributionSpec["family"][] = ["lognormal", "pareto", "zipf", "beta", "mixture", "recorded"];

/** The largest count of ranks of a `zipf` law. Its table has 8 bytes for each rank, so this count needs 0.8 GB. */
export const ZIPF_LIMIT = 100_000_000;

/** This function throws a `RangeError` for a value of a family that is not a finite number or that does not pass `valid`. */
function checkValue(family: string, name: string, value: unknown, valid: (value: number) => boolean, rule: string): asserts value is number {
  if (typeof value !== "number" || !Number.isFinite(value) || !valid(value)) throw new RangeError(`${family}: ${name} is ${String(value)}, and it must be ${rule}.`);
}

/** This function throws a `RangeError` for a parameter that is not a number or a pair of numbers. Both ends of a range must pass `valid`. */
function checkParam(family: string, name: string, param: Param, valid: (value: number) => boolean, rule: string): void {
  if (!Array.isArray(param)) return checkValue(family, name, param, valid, rule);
  if (param.length !== 2) throw new RangeError(`${family}: the range of ${name} has ${param.length} items, not a start and an end.`);
  for (const value of param) checkValue(family, name, value, valid, rule);
  if (param[0] > param[1]) throw new RangeError(`${family}: the range of ${name} starts above its end.`);
}

/** This function gives the value of a parameter: the number, or one draw from the range. */
function valueOf(param: Param, r: Random): number {
  return typeof param === "number" ? param : r.range(param[0], param[1]);
}

/** This function throws a `RangeError` for a list with no item. */
function checkList(family: string, name: string, list: readonly unknown[] | undefined): void {
  if (!((list?.length ?? 0) > 0)) throw new RangeError(`${family}: the list of the ${name} is empty.`);
}

const positive = (value: number): boolean => value > 0;
const notNegative = (value: number): boolean => value >= 0;

/** This function checks a spec and draws each parameter with a range one time, in the order of the fields. A bad spec is a `RangeError`. */
export function pointOf(spec: DistributionSpec, r: Random): FamilyPoint {
  switch (spec.family) {
    case "lognormal":
      checkParam("lognormal", "sigma", spec.sigma, notNegative, "0 or more");
      checkParam("lognormal", "mu", spec.mu, () => true, "finite");
      return { family: "lognormal", mu: valueOf(spec.mu, r), sigma: valueOf(spec.sigma, r) };
    case "pareto":
      checkParam("pareto", "scale", spec.scale, positive, "above 0");
      checkParam("pareto", "shape", spec.shape, positive, "above 0");
      return { family: "pareto", scale: valueOf(spec.scale, r), shape: valueOf(spec.shape, r) };
    case "zipf":
      checkWhole("zipf", "n", spec.n, 1);
      if (spec.n > ZIPF_LIMIT) throw new RangeError(`zipf: n is ${spec.n}, more than ${ZIPF_LIMIT}.`);
      checkParam("zipf", "exponent", spec.exponent, notNegative, "0 or more");
      return { family: "zipf", n: spec.n, exponent: valueOf(spec.exponent, r) };
    case "beta":
      checkParam("beta", "a", spec.a, positive, "above 0");
      checkParam("beta", "b", spec.b, positive, "above 0");
      return { family: "beta", a: valueOf(spec.a, r), b: valueOf(spec.b, r) };
    case "mixture": {
      checkList("mixture", "parts", spec.parts);
      const weights = spec.parts.map(({ weight }) => weight);
      for (const weight of weights) checkValue("mixture", "weight", weight, positive, "above 0");
      if (!Number.isFinite(weights.reduce((sum, weight) => sum + weight, 0))) throw new RangeError("mixture: the sum of the weights is not finite.");
      return { family: "mixture", weights, parts: spec.parts.map(({ part }) => pointOf(part, r)) };
    }
    case "recorded":
      checkList("recorded", "values", spec.values);
      for (const value of spec.values) checkValue("recorded", "value", value, () => true, "finite");
      return { family: "recorded", values: spec.values };
    default:
      throw new RangeError(`distribution: the family is ${String((spec as { family?: unknown } | undefined)?.family)}, not one of ${FAMILIES.join(", ")}.`);
  }
}

/** This function gives the sums of the weights `rank^-exponent` of the ranks from 1 to each rank. */
export function zipfTotals(n: number, exponent: number): Float64Array {
  const totals = new Float64Array(n);
  let total = 0;
  for (let rank = 1; rank <= n; rank++) {
    total += Math.pow(rank, -exponent);
    totals[rank - 1] = total;
  }
  return totals;
}
