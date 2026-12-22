/**
 * The A/A noise of a gate on a CPU model, from the earlier runs of all gates. One CPU model can be noisy for one gate and quiet
 * for another, and most pairs of a gate and a CPU model have few runs. So the model pools the runs in part (`crossedEffects`):
 * a CPU model has an effect that the gates share, a gate has its own effect, and so has each pair.
 */
import { type CrossedPrediction, crossedEffects, wilson } from "@mark1russell7/rigor-statistics";

/** The A/A noise of one run of a gate. */
export interface NoiseRead {
  /** The name of the gate, for example `sections`. */
  readonly gate: string;
  /** The CPU model of the job, as `benchEnv` gives it. */
  readonly cpu: string;
  /** The count of rounds of the run. */
  readonly rounds: number;
  /** The A/A spread of the run on a log scale, for example from `aaSpread`. It is above 0. */
  readonly spread: number;
}

/** The options of `noiseModel`. */
export interface NoiseModelOptions {
  /**
   * The power of the rounds in the spread: the spread falls as `rounds ** -power`. The default is 0.5, the law of a median of
   * independent rounds. Give 0 for a spread that does not change with the rounds.
   */
  readonly roundsPower?: number;
}

/** The A/A spread that the model expects for the next run of a gate on a CPU model. */
export interface NoiseEstimate {
  readonly gate: string;
  readonly cpu: string;
  readonly rounds: number;
  /** The middle of the law on a log scale. */
  readonly spread: number;
  /** The interval of the spread of the next run. */
  readonly low: number;
  readonly high: number;
  readonly level: number;
  /** The count of the runs of the gate on the CPU model. */
  readonly runs: number;
  /** The count of the runs of the gate, on each CPU model. With 0, the estimate has no effect of the gate. */
  readonly gateRuns: number;
  /** The count of the runs on the CPU model, of each gate. With 0, the estimate has no effect of the CPU model. */
  readonly cpuRuns: number;
}

/** The model of the noise. */
export interface NoiseModel {
  /** The count of the runs of the fit. */
  readonly runs: number;
  /** The standard deviations of the log of the spread: between the gates, between the CPU models, between the pairs, and between the runs of one pair. */
  readonly sd: { readonly gate: number; readonly cpu: number; readonly pair: number; readonly run: number };
  /** This function gives the spread of the next run of a gate. The level of the interval has the default 0.95. */
  readonly noise: (gate: string, cpu: string, rounds: number, level?: number) => NoiseEstimate;
}

/** This function examines a read. */
function checkRead(caller: string, read: NoiseRead): void {
  if (typeof read.gate !== "string" || read.gate === "" || typeof read.cpu !== "string" || read.cpu === "") throw new RangeError(`${caller}: the gate and the CPU model of a run are strings that are not empty.`);
  checkRounds(caller, read.rounds);
  if (!(read.spread > 0 && Number.isFinite(read.spread))) throw new RangeError(`${caller}: the spread of a run is a finite number above 0, not ${read.spread}.`);
}

function checkRounds(caller: string, rounds: number): void {
  if (!(Number.isSafeInteger(rounds) && rounds >= 1)) throw new RangeError(`${caller}: the rounds are a whole number of 1 or more, not ${rounds}.`);
}

/**
 * This function fits the A/A noise by the gate and the CPU model. It reads the log of the spread, at one round.
 * A gate or a CPU model with no run starts from the pooled estimate, with a wider interval.
 *
 * @param reads - The earlier runs, 3 or more
 * @param options - The power of the rounds
 */
export function noiseModel(reads: readonly NoiseRead[], options: NoiseModelOptions = {}): NoiseModel {
  const power = options.roundsPower ?? 0.5;
  if (!(power >= 0 && Number.isFinite(power))) throw new RangeError(`noiseModel: the power of the rounds is finite and 0 or more, not ${power}.`);
  for (const read of reads) checkRead("noiseModel", read);
  const fit = crossedEffects(reads.map((read) => ({ row: read.gate, column: read.cpu, value: Math.log(read.spread) + power * Math.log(read.rounds) })));
  // The law of a pair at one round does not change with the rounds, so a choice between many counts reads it one time.
  const laws = new Map<string, CrossedPrediction>();
  const lawOf = (gate: string, cpu: string, level: number): CrossedPrediction => {
    const key = JSON.stringify([gate, cpu, level]);
    const law = laws.get(key) ?? fit.predict(gate, cpu, { level });
    laws.set(key, law);
    return law;
  };
  return {
    runs: fit.count,
    sd: { gate: fit.sd.row, cpu: fit.sd.column, pair: fit.sd.cell, run: fit.sd.value },
    noise: (gate, cpu, rounds, level = 0.95) => {
      checkRounds("noiseModel", rounds);
      const { estimate, low, high, values, rowValues, columnValues } = lawOf(gate, cpu, level);
      const at = (value: number): number => Math.exp(value - power * Math.log(rounds));
      return { gate, cpu, rounds, spread: at(estimate), low: at(low), high: at(high), level, runs: values, gateRuns: rowValues, cpuRuns: columnValues };
    },
  };
}

/** The options of `startChoice`. */
export interface StartOptions {
  readonly gate: string;
  readonly cpu: string;
  /** The noise cap of the gate on a log scale. A run with a larger spread cannot decide. */
  readonly cap: number;
  /** The counts of rounds that a run can have, for example `[10, 20]`. */
  readonly rounds: readonly number[];
  /** The chance that the first run is quiet, for the count that the function chooses. It is above 0.5. The default is 0.8. */
  readonly quiet?: number;
}

/** The rounds of the first run of a gate. */
export interface StartChoice {
  /** The smallest count with a quiet run at the chance `quiet`, or else the largest count. */
  readonly rounds: number;
  /** The value is `true` when the count gives a quiet run at the chance `quiet`. */
  readonly enough: boolean;
  /** The estimate of the count. Its `high` is the bound that the choice reads: the chance `quiet` is below it. */
  readonly estimate: NoiseEstimate;
  /** The reason of the choice, in one sentence. */
  readonly reason: string;
}

const percent = (x: number): string => `${Math.round(1000 * x) / 10} %`;

/**
 * This function gives the rounds of the first run of a gate on a CPU model. A run with too few rounds on a noisy computer cannot
 * decide, and its minutes have no use. The choice reads the upper bound of the spread and not its middle. Thus a pair with few runs
 * starts with more rounds, and each new run makes the bound tighter.
 */
export function startChoice(model: NoiseModel, options: StartOptions): StartChoice {
  const { gate, cpu, cap } = options;
  const quiet = options.quiet ?? 0.8;
  if (!(cap > 0 && Number.isFinite(cap))) throw new RangeError(`startChoice: the noise cap is a finite number above 0, not ${cap}.`);
  if (!(quiet > 0.5 && quiet < 1)) throw new RangeError(`startChoice: the chance of a quiet run is above 0.5 and below 1, not ${quiet}.`);
  if (options.rounds.length === 0) throw new RangeError("startChoice: the list of the counts of rounds is empty.");
  for (const rounds of options.rounds) checkRounds("startChoice", rounds);
  const counts = [...options.rounds].sort((a, b) => a - b);
  // The share `quiet` of the law is below the upper end of a two-sided interval of the level 2 quiet - 1.
  const estimates = counts.map((rounds) => model.noise(gate, cpu, rounds, 2 * quiet - 1));
  const found = estimates.find((estimate) => estimate.high <= cap);
  const estimate = found ?? estimates.at(-1)!;
  const from = `${estimate.runs} runs of the gate ${JSON.stringify(gate)} on ${JSON.stringify(cpu)}, ${estimate.gateRuns} of the gate and ${estimate.cpuRuns} on the CPU model`;
  const reason =
    found === undefined
      ? `No count of rounds gives a quiet run at the chance ${percent(quiet)}: at ${estimate.rounds} rounds, the A/A spread is below ${percent(estimate.high)}, and the noise cap is ${percent(cap)} (${from}).`
      : `At ${estimate.rounds} rounds, the A/A spread is below ${percent(estimate.high)} at the chance ${percent(quiet)}, and the noise cap is ${percent(cap)} (${from}).`;
  return { rounds: estimate.rounds, enough: found !== undefined, estimate, reason };
}

/** The check of the model on held-out runs. */
export interface NoiseCheckRead {
  /** The count of the held-out runs. */
  readonly runs: number;
  /** The count and the share of the held-out runs inside their interval. */
  readonly inside: number;
  readonly share: number;
  /** The Wilson interval of the share at 95 %. */
  readonly low: number;
  readonly high: number;
  readonly level: number;
  /** The value is `true` when the Wilson interval holds the level. A gate of the model fails on `false`. */
  readonly covers: boolean;
  /** The root of the mean square of the errors of the log of the spread, for the model. */
  readonly error: number;
  /** The same error for one mean of all other runs. The model has a use when its error is smaller. */
  readonly pooledError: number;
}

/**
 * This function examines the model on held-out runs. For each run, it fits the model on the other runs and predicts the run.
 * The level of the intervals has the default 0.8, because few runs show a fault at a level near 1 only late.
 */
export function noiseModelCheck(reads: readonly NoiseRead[], options: NoiseModelOptions & { readonly level?: number } = {}): NoiseCheckRead {
  const level = options.level ?? 0.8;
  if (reads.length < 4) throw new RangeError(`noiseModelCheck: the check needs 4 runs or more, not ${reads.length}.`);
  const power = options.roundsPower ?? 0.5;
  for (const read of reads) checkRead("noiseModelCheck", read);
  const values = reads.map((read) => Math.log(read.spread) + power * Math.log(read.rounds));
  const sum = values.reduce((total, value) => total + value, 0);
  let inside = 0;
  let squares = 0;
  let pooled = 0;
  for (const [i, read] of reads.entries()) {
    const estimate = noiseModel(reads.filter((_, j) => j !== i), options).noise(read.gate, read.cpu, read.rounds, level);
    if (read.spread >= estimate.low && read.spread <= estimate.high) inside += 1;
    squares += Math.log(read.spread / estimate.spread) ** 2;
    pooled += (values[i]! - (sum - values[i]!) / (reads.length - 1)) ** 2;
  }
  const { low, high } = wilson(inside, reads.length);
  return { runs: reads.length, inside, share: inside / reads.length, low, high, level, covers: low <= level && level <= high, error: Math.sqrt(squares / reads.length), pooledError: Math.sqrt(pooled / reads.length) };
}
