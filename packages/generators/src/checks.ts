// The one check of a whole number. Each module of this package uses it, so each error has the same form.

/** This function tells if a value is a safe integer of `least` or more. */
export function isWhole(value: unknown, least: number): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= least;
}

/** This function throws a `RangeError` for a value that is not a safe integer of `least` or more. The error names the caller and the argument. */
export function checkWhole(caller: string, name: string, value: unknown, least: number): asserts value is number {
  if (!isWhole(value, least)) throw new RangeError(`${caller}: ${name} is a whole number of ${least} or more, not ${String(value)}.`);
}
