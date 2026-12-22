/**
 * The records with many measures. A child gives a list of named values with units, for example its CPU time and its heap.
 * The A/A pairs of a run give the noise floor of each measure. A candidate pair gives a read of each measure against its floor.
 *
 * A time has a verdict with an interval (`timeVerdict`). A measure can be 0, so a ratio is not safe. Thus a read uses differences.
 */
import { median, noiseFloor } from "@mark1russell7/rigor-statistics";
import type { ChildFields, ChildMeasure, ChildMeasures } from "./child-types.ts";
import type { Arm } from "./paired.ts";

/** A record of one round with the fields of the child of each arm. A `FreshRecord` is one. */
export interface MeasuredRecord {
  readonly case: string;
  readonly round: number;
  readonly fields?: { readonly a: ChildFields; readonly b: ChildFields };
}

/** The noise floor of one measure on one case, from the A/A records of a run. */
export interface MeasureFloor {
  readonly case: string;
  readonly measure: string;
  readonly unit: string;
  /** The count of the A/A rounds where the two children give the measure. */
  readonly rounds: number;
  /** The median of the values of all the children: the level of the measure on this case. */
  readonly level: number;
  /** The median of the differences `b - a`. A bias far from 0 is an effect of the order or of the machine. */
  readonly bias: number;
  /**
   * The noise floor: `k` standard deviations of the differences `b - a`, by `noiseFloor` of `rigor-statistics`. A smaller difference is not
   * a result. With fewer than `MEASURE_FLOOR_ROUNDS` rounds, it is `null`.
   */
  readonly floor: number | null;
}

/** The state of a read of a measure. `"no-floor"`: the A/A records give no floor for this measure on this case. */
export type MeasureState = "less" | "more" | "noise" | "no-floor";

/** The read of one measure of a candidate pair on one case. */
export interface MeasureRead {
  readonly case: string;
  readonly measure: string;
  readonly unit: string;
  /** The count of the rounds where the two children give the measure. */
  readonly rounds: number;
  /** The median of the values of the baseline arm. */
  readonly a: number;
  /** The median of the values of the candidate arm. */
  readonly b: number;
  /** The median of the differences `b - a` over the rounds. */
  readonly difference: number;
  /** The noise floor of the A/A records, or `null`. */
  readonly floor: number | null;
  /** The state is `"less"` or `"more"` only when the difference is past the floor. */
  readonly state: MeasureState;
}

/** The fewest A/A rounds that give a noise floor. This is the rule of 5 seeds of `noiseFloor`. */
export const MEASURE_FLOOR_ROUNDS = 5;

/** The values of one measure on one case, one pair for each round. */
interface Group {
  readonly case: string;
  readonly measure: string;
  readonly unit: string;
  readonly a: number[];
  readonly b: number[];
}

/**
 * This function examines the field `measures` of a child line, and gives a copy of it. Each measure has a name that is not empty, a
 * finite value and a unit. A field that is not valid is an error, so a wrong value does not go into a record.
 */
export function checkedMeasures(value: unknown): ChildMeasures {
  const bad = (why: string): Error => new Error(`childLine: the measures are an object of names, each with a finite value and a unit. ${why}`);
  if (typeof value !== "object" || value === null || Array.isArray(value)) throw bad(`The field is ${JSON.stringify(value)}.`);
  const entries = Object.entries(value).map(([name, measure]): [string, ChildMeasure] => {
    if (name === "") throw bad("A name is empty.");
    const { value: amount, unit } = (typeof measure === "object" && measure !== null ? measure : {}) as Record<string, unknown>;
    if (!(typeof amount === "number" && Number.isFinite(amount) && typeof unit === "string" && unit !== "")) throw bad(`The measure ${JSON.stringify(name)} is ${JSON.stringify(measure)}.`);
    return [name, { value: amount, unit }];
  });
  // Object.fromEntries makes own fields, so a name such as "__proto__" stays a plain field.
  return Object.fromEntries(entries);
}

/** This function groups the values by case and measure, in the order of the first record. It throws for two units of one measure and for two records of one round. */
function groupsOf(name: string, records: readonly MeasuredRecord[]): Group[] {
  const groups = new Map<string, Group>();
  const seen = new Set<string>();
  for (const record of records) {
    const at = JSON.stringify([record.case, record.round]);
    if (seen.has(at)) throw new RangeError(`${name}: the case ${JSON.stringify(record.case)} has 2 records of the round ${record.round}. Give the records of one pair and one job.`);
    seen.add(at);
    const of = (arm: Arm): ReadonlyMap<string, ChildMeasure> => new Map(Object.entries(record.fields?.[arm].measures ?? {}));
    const other = of("b");
    for (const [measure, a] of of("a")) {
      const b = other.get(measure);
      // A child gives no live heap when no full GC ran. Such a round has no pair for this measure.
      if (b === undefined) continue;
      const key = JSON.stringify([record.case, measure]);
      const group = groups.get(key) ?? { case: record.case, measure, unit: a.unit, a: [], b: [] };
      for (const { unit } of [a, b]) {
        if (unit !== group.unit) throw new RangeError(`${name}: the measure ${JSON.stringify(measure)} of the case ${JSON.stringify(record.case)} has the units ${group.unit} and ${unit}.`);
      }
      group.a.push(a.value);
      group.b.push(b.value);
      groups.set(key, group);
    }
  }
  return [...groups.values()];
}

/** This function gives the differences `b - a` of a group, one for each round. */
const differences = (group: Group): number[] => group.b.map((b, i) => b - (group.a[i] as number));

/**
 * This function gives the noise floor of each measure on each case, from the A/A records of one job. Two children of one build do
 * the same work. Thus the spread of their differences is the noise of the measure.
 *
 * @param aa - The A/A records of one job.
 * @param k - The count of standard deviations of a floor. The default is 2.
 */
export function measureFloors(aa: readonly MeasuredRecord[], k = 2): MeasureFloor[] {
  if (!(Number.isFinite(k) && k > 0)) throw new RangeError(`measureFloors: k is a finite number above 0, not ${k}.`);
  return groupsOf("measureFloors", aa).map((group) => {
    const d = differences(group);
    return {
      case: group.case,
      measure: group.measure,
      unit: group.unit,
      rounds: d.length,
      level: median([...group.a, ...group.b]),
      bias: median(d),
      floor: d.length < MEASURE_FLOOR_ROUNDS ? null : noiseFloor(d, { k, minimum: MEASURE_FLOOR_ROUNDS }),
    };
  });
}

/**
 * This function reads each measure of a candidate pair against the noise floor of its A/A pair. The state is `"less"` or
 * `"more"` only for a median difference past the floor.
 *
 * @param records - The records of the candidate pair of one job.
 * @param floors - The floors of the A/A pair of the same job, from `measureFloors`.
 */
export function measureReads(records: readonly MeasuredRecord[], floors: readonly MeasureFloor[]): MeasureRead[] {
  return groupsOf("measureReads", records).map((group) => {
    const found = floors.find((each) => each.case === group.case && each.measure === group.measure);
    if (found !== undefined && found.unit !== group.unit) {
      throw new RangeError(`measureReads: the measure ${JSON.stringify(group.measure)} of the case ${JSON.stringify(group.case)} has the units ${group.unit} and ${found.unit}.`);
    }
    const difference = median(differences(group));
    const floor = found?.floor ?? null;
    const state: MeasureState = floor === null ? "no-floor" : Math.abs(difference) <= floor ? "noise" : difference < 0 ? "less" : "more";
    return { case: group.case, measure: group.measure, unit: group.unit, rounds: group.a.length, a: median(group.a), b: median(group.b), difference, floor, state };
  });
}
