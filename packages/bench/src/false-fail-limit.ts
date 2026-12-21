/**
 * The limit of a gate from a stated false-fail rate. The rule of `runLimit` is the worst value plus the spread. That limit
 * grows with the count of reads, so it does not converge. This limit is an order statistic of the A/A reads. It is the
 * smallest limit whose false-fail rate on A/A reads stays at the stated rate or less, at a stated confidence.
 *
 * Let x_(k) be the k-th smallest of n exchangeable reads. The share of the population above x_(k) has the law
 * Beta(n - k + 1, k). So the chance that this share is above the rate r is P(X >= k), for X ~ Binomial(n, 1 - r). The limit
 * is x_(k) for the smallest k with that chance at 1 - level or less. As n grows, the limit goes to the (1 - r) quantile.
 *
 * `falseFailLimits` also splits the reads by CPU model. A limit from the pool of all reads can hold on the pool and fail on one
 * model. So each model gets a count of its reads past the pool limit, and a one-sided binomial test in one Holm family.
 */
import { binomialTest, clopperPearson, holm } from "@mark1russell7/rigor-statistics";
import type { Better } from "./model-limit.ts";
import { type ModelRead, UNKNOWN_MODEL } from "./model.ts";

/** The options of `falseFailLimit`. */
export interface FalseFailOptions {
  /** The stated false-fail rate: the largest share of A/A reads past the limit. It is above 0 and below 1. The default is 0.05. */
  readonly rate?: number;
  /** The confidence of the bound on the rate. It is above 0.5 and below 1. The default is 0.95. */
  readonly level?: number;
  /** The direction of a good change of the measure. The default is `lower`, so a false fail is a read above the limit. */
  readonly better?: Better;
  /** The decimals of the limit. The limit goes away from the reads at its last digit. The default is 4. */
  readonly digits?: number;
}

/**
 * The state of a limit. `holds`: the bound on the false-fail rate is the stated rate or less. `too-few`: the reads cannot give
 * that bound. Then the limit is the worst read, and `bound` is the best bound that the reads give.
 */
export type FalseFailStatus = "holds" | "too-few";

/** A limit from a stated false-fail rate, with its derivation. */
export interface FalseFailLimit {
  readonly status: FalseFailStatus;
  readonly limit: number;
  /** The rank of the read of the limit, from 1, counted from the better end. The limit is the read of this rank, rounded. */
  readonly rank: number;
  /** The count of reads past the limit: the false fails of the sample. It is n - rank or less. */
  readonly fails: number;
  /** The one-sided upper bound at `level` of the false-fail rate of the limit, from the rank. */
  readonly bound: number;
  readonly rate: number;
  readonly level: number;
  /** The fewest reads that give the stated rate at the level: the smallest n with (1 - rate)^n at 1 - level or less. */
  readonly needed: number;
  readonly values: readonly number[];
}

interface Checked {
  readonly rate: number;
  readonly level: number;
  readonly better: Better;
  readonly digits: number;
}

function checkOptions(name: string, options: FalseFailOptions): Checked {
  const rate = options.rate ?? 0.05;
  const level = options.level ?? 0.95;
  const better = options.better ?? "lower";
  const digits = options.digits ?? 4;
  if (!(rate > 0 && rate < 1)) throw new RangeError(`${name}: the rate is above 0 and below 1, not ${rate}.`);
  if (!(level > 0.5 && level < 1)) throw new RangeError(`${name}: the level is above 0.5 and below 1, not ${level}.`);
  if (better !== "lower" && better !== "higher") throw new RangeError(`${name}: better is "lower" or "higher", not ${String(better)}.`);
  if (!(Number.isSafeInteger(digits) && digits >= 0 && digits <= 12)) throw new RangeError(`${name}: the digits are a whole number from 0 to 12, not ${digits}.`);
  return { rate, level, better, digits };
}

/** This function gives the fewest reads whose worst read has a bound on the false-fail rate of `rate` or less at `level`. */
export function falseFailReads(rate = 0.05, level = 0.95): number {
  checkOptions("falseFailReads", { rate, level });
  const [logTail, logKeep] = [Math.log(1 - level), Math.log1p(-rate)];
  let n = Math.max(1, Math.ceil(logTail / logKeep));
  // A float error in the ratio can give one read too many.
  while (n > 1 && (n - 1) * logKeep <= logTail) n -= 1;
  return n;
}

/** The one-sided upper bound at `level` of the share of the population past the read of rank `rank` of `n` reads. */
function boundOf(rank: number, n: number, level: number): number {
  // The share past x_(k) is Beta(n - k + 1, k): the one-sided Clopper-Pearson high end of n - k past of n.
  return clopperPearson(n - rank, n, 2 * level - 1).high;
}

/**
 * This function gives the smallest limit whose false-fail rate on the A/A reads `values` is `rate` or less, at the confidence
 * `level`. Each value is one A/A read of the measure that the gate examines, for example the median ratio of one job.
 * - The reads must be exchangeable with the read of a later A/A run. Rows of one job share the noise of that job. So give one read for each job, or the bound is false.
 * - With fewer than `falseFailReads(rate, level)` reads, the status is `too-few`. Then the limit is the worst read, and `bound` tells its real rate.
 * - For `higher`, a false fail is a read below the limit, and the limit goes down at its last digit.
 * - The function refuses an empty list and a value that is not finite.
 */
export function falseFailLimit(values: readonly number[], options: FalseFailOptions = {}): FalseFailLimit {
  const { rate, level, better, digits } = checkOptions("falseFailLimit", options);
  if (values.length === 0) throw new RangeError("falseFailLimit: the list is empty.");
  for (const v of values) if (!Number.isFinite(v)) throw new RangeError(`falseFailLimit: each value is a finite number, not ${v}.`);
  const n = values.length;
  // The order from the better end: ascending for lower, descending for higher.
  const order = [...values].sort((a, b) => (better === "lower" ? a - b : b - a));
  // The chance that the share past x_(k) is above the rate is P(X >= k), X ~ Binomial(n, 1 - rate). It falls as k grows.
  let rank = 1;
  while (rank < n && binomialTest(rank, n, 1 - rate, "greater") > 1 - level) rank += 1;
  const status: FalseFailStatus = binomialTest(rank, n, 1 - rate, "greater") <= 1 - level ? "holds" : "too-few";
  const read = order[rank - 1] as number;
  const scale = 10 ** digits;
  const limit = better === "lower" ? Math.ceil(read * scale - 1e-9) / scale : Math.floor(read * scale + 1e-9) / scale;
  const fails = values.filter((v) => (better === "lower" ? v > limit : v < limit)).length;
  return { status, limit, rank, fails, bound: boundOf(rank, n, level), rate, level, needed: falseFailReads(rate, level), values: [...values] };
}

/**
 * The state of one model against the pool limit. `over`: its false-fail rate is above the stated rate, after Holm over the
 * models of the case. `within`: the upper bound of its rate is the stated rate or less. `no read`: the reads do not decide.
 */
export type ModelFalseFailStatus = "over" | "within" | "no read";

/** One CPU model of one case, against the pool limit of the case. */
export interface ModelFalseFail {
  readonly model: string;
  readonly reads: number;
  /** The count of reads of the model past the pool limit. */
  readonly fails: number;
  /** The share `fails / reads`. */
  readonly share: number;
  /** The one-sided Clopper-Pearson interval of the share at `level`. */
  readonly low: number;
  readonly high: number;
  /** The p of the claim "the false-fail rate of the model is the stated rate or less", and its Holm adjustment over the models. */
  readonly p: number;
  readonly adjusted: number;
  readonly status: ModelFalseFailStatus;
  /** The limit from the reads of this model alone. */
  readonly own: FalseFailLimit;
}

/** The limit of one case from the pool of its reads, and the read of each CPU model against it. */
export interface CaseFalseFailLimit {
  readonly case: string;
  readonly pool: FalseFailLimit;
  /** One row for each model, sorted by name. Reads with no CPU model stay in the pool, and they have no row. */
  readonly models: readonly ModelFalseFail[];
  /** True when a model reads `over`: the pool limit does not hold on that model, so the gate needs a limit for each model. */
  readonly split: boolean;
}

/**
 * This function gives the false-fail limit of each case from the pool of its A/A reads, sorted by case. It also reads each
 * CPU model against the pool limit. The test of a model is one-sided and exact: P(X >= fails), X ~ Binomial(reads, rate).
 * Holm at 1 - `level` corrects the models of one case. A model that reads `over` sets `split`.
 * A model of `no read` is not proof of a good limit: few reads have little power.
 */
export function falseFailLimits(reads: readonly ModelRead[], options: FalseFailOptions = {}): CaseFalseFailLimit[] {
  const { rate, level, better } = checkOptions("falseFailLimits", options);
  const groups = new Map<string, ModelRead[]>();
  for (const read of reads) {
    if (!Number.isFinite(read.value)) throw new RangeError(`falseFailLimits: the read of ${read.case} on ${read.model} is not a finite number.`);
    groups.set(read.case, [...(groups.get(read.case) ?? []), read]);
  }
  return [...groups.keys()].sort().map((name): CaseFalseFailLimit => {
    const own = groups.get(name)!;
    const pool = falseFailLimit(
      own.map((r) => r.value),
      options,
    );
    const byModel = new Map<string, number[]>();
    for (const r of own) if (r.model !== UNKNOWN_MODEL) byModel.set(r.model, [...(byModel.get(r.model) ?? []), r.value]);
    const names = [...byModel.keys()].sort();
    const facts = names.map((model) => {
      const values = byModel.get(model)!;
      const fails = values.filter((v) => (better === "lower" ? v > pool.limit : v < pool.limit)).length;
      const interval = clopperPearson(fails, values.length, 2 * level - 1);
      return { model, values, fails, low: interval.low, high: interval.high, p: binomialTest(fails, values.length, rate, "greater") };
    });
    const corrected = holm(
      facts.map((f) => f.p),
      1 - level,
    );
    const models = facts.map((f, i): ModelFalseFail => {
      const c = corrected[i]!;
      const status: ModelFalseFailStatus = c.reject ? "over" : f.high <= rate ? "within" : "no read";
      const reads = f.values.length;
      return { model: f.model, reads, fails: f.fails, share: f.fails / reads, low: f.low, high: f.high, p: f.p, adjusted: c.adjusted, status, own: falseFailLimit(f.values, options) };
    });
    return { case: name, pool, models, split: models.some((m) => m.status === "over") };
  });
}
