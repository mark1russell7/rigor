import { random, seedOf } from "@mark1russell7/rigor-generators";
import { describe, expect, it } from "vitest";
import { type FindingVerdict, type PrecisionPeriod, type VerdictCounts, labelPrecision, precisionOrder, verdictCounts, wilson } from "./index.ts";

const counts = (real: number, wrong: number, undecided = 0, unchecked = 0): VerdictCounts => ({ real, false: wrong, undecided, unchecked });
const period = (id: string, high: VerdictCounts, low: VerdictCounts): PrecisionPeriod => ({ id, high, low });

describe("labelPrecision", () => {
  it("keeps the undecided and the unchecked findings out of the precision, and counts them", () => {
    const verdicts: FindingVerdict[] = ["real", "real", "real", "false", "undecided", undefined, undefined];
    expect(verdictCounts(verdicts)).toEqual(counts(3, 1, 1, 2));
    expect(labelPrecision([verdictCounts(verdicts)])).toEqual({ ...counts(3, 1, 1, 2), findings: 7, checked: 4, precision: 0.75, interval: wilson(3, 4) });
  });

  it("gives no precision and no interval with no checked finding", () => {
    expect(labelPrecision([counts(0, 0, 2, 3)])).toEqual({ ...counts(0, 0, 2, 3), findings: 5, checked: 0, precision: undefined, interval: undefined });
    expect(labelPrecision([]).findings).toBe(0);
  });

  it("weighs each verdict the same over the periods, not each period", () => {
    expect(labelPrecision([counts(1, 0), counts(0, 9)]).precision).toBe(0.1);
  });

  it("gives the same read for the sum of the parts and for the whole, for 200 seeded samples", () => {
    for (let i = 0; i < 200; i++) {
      const r = random(seedOf(`label-precision/${i}`));
      const verdicts = Array.from({ length: r.int(0, 60) }, () => r.pick<FindingVerdict>(["real", "false", "undecided", undefined]));
      const at = r.int(0, verdicts.length);
      expect(labelPrecision([verdictCounts(verdicts.slice(0, at)), verdictCounts(verdicts.slice(at))])).toEqual(labelPrecision([verdictCounts(verdicts)]));
    }
  });

  it("refuses a count that is not a whole number of 0 or more", () => {
    for (const bad of [-1, 0.5, Number.NaN]) expect(() => labelPrecision([counts(1, bad)])).toThrow(`the count false is a whole number of 0 or more, not ${bad}`);
  });
});

describe("precisionOrder", () => {
  const good = Array.from({ length: 5 }, (_, i) => period(`w${i}`, counts(4, 1), counts(1, 1)));

  it("holds with 5 periods that hold and a pooled precision that holds", () => {
    const read = precisionOrder(good);
    expect(read).toMatchObject({ need: 5, periods: ["w0", "w1", "w2", "w3", "w4"], held: ["w0", "w1", "w2", "w3", "w4"], holds: true });
    expect([read.high.precision, read.low.precision]).toEqual([0.8, 0.5]);
    expect(precisionOrder(good.slice(1)).holds).toBe(false);
    expect(precisionOrder(good.slice(1), { need: 4 }).holds).toBe(true);
  });

  it("does not count a period with no checked finding in one group", () => {
    const read = precisionOrder([...good.slice(1), period("empty", counts(9, 0), counts(0, 0, 1, 4))]);
    expect(read.periods).not.toContain("empty");
    expect(read).toMatchObject({ holds: false, high: { real: 16 } });
  });

  it("does not hold when one large period turns the pooled precision", () => {
    const read = precisionOrder([...good, period("big", counts(10, 90), counts(50, 50))]);
    expect(read.held).toHaveLength(5);
    expect(read.holds).toBe(false);
  });

  it("holds for two equal fractions of different counts", () => {
    expect(precisionOrder([period("a", counts(1, 2), counts(3, 6))], { need: 1 }).holds).toBe(true);
  });

  it("does not hold with no period, and refuses a bad need", () => {
    expect(precisionOrder([])).toMatchObject({ periods: [], held: [], holds: false, high: { precision: undefined } });
    for (const need of [0, 1.5]) expect(() => precisionOrder([], { need })).toThrow(RangeError);
  });
});
