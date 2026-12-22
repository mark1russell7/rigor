import { random } from "@mark1russell7/rigor-generators";
import { describe, expect, it } from "vitest";
import { type PromotionFacts, type PromotionRow, type PromotionRules, promotionLineText, promotionTest } from "./promotion.ts";

const rules: PromotionRules = {
  hard: ["overlaps"],
  guards: [{ measure: "area" }],
  wins: [{ measure: "length" }, { measure: "fill", better: "higher" }],
  medianWorse: 0.02,
  tailWorse: 0.1,
  tailShare: 0.05,
  gainMin: 0.05,
};
const row = (measure: string, i: number, base: number, candidate: number): PromotionRow => ({ measure, key: `input-${i}`, base, candidate });
const of = (measure: string, ratio: (i: number) => number, base = 100, n = 40): PromotionRow[] => Array.from({ length: n }, (_, i) => row(measure, i, base, base * ratio(i)));
const good = { overlaps: of("overlaps", () => 1, 0), area: of("area", () => 1), length: of("length", (i) => (i % 10 === 0 ? 1.01 : 0.9)), fill: of("fill", () => 1) };
const facts = (change: Partial<typeof good> = {}, other: Partial<PromotionFacts> = {}): PromotionFacts => ({
  rows: Object.values({ ...good, ...change }).flat(),
  determinism: { outcome: "pass", reason: "Each input has one hash." },
  time: { outcome: "same", reason: "The interval is in the margin." },
  timeTail: "no large input",
  ...other,
});
const lineOf = (f: PromotionFacts, name: string): string | undefined => promotionTest(f, rules).lines.find((l) => l.case === name)?.outcome;

describe("promotionTest", () => {
  it("promotes a candidate that passes each line", () => {
    const test = promotionTest(facts(), rules);
    expect(test.decision).toBe("promote");
    expect(test.inputs).toBe(40);
    expect(test.lines.map((l) => l.case)).toEqual(["hard: overlaps", "determinism", "median: area", "tail: area", "gain", "time", "time tail"]);
    expect(test.gains[0]).toMatchObject({ measure: "length", wins: 36, losses: 4, passes: true });
    expect(test.gains[1]).toMatchObject({ measure: "fill", ratio: 1, passes: false });
    expect(promotionLineText(test.lines[4]!)).toContain('"length" has the median ratio 0.9');
  });

  it("keeps the default for one more overlap, a worse median or a worse tail", () => {
    const overlap = facts({ overlaps: [...good.overlaps.slice(1), row("overlaps", 0, 0, 1)] });
    expect(promotionTest(overlap, rules).decision).toBe("keep");
    expect(lineOf(overlap, "hard: overlaps")).toBe("beyond");
    expect(lineOf(facts({ area: of("area", () => 1.03) }), "median: area")).toBe("beyond");
    const tail = facts({ area: of("area", (i) => (i < 3 ? 1.2 : 1)) });
    expect(lineOf(tail, "median: area")).toBe("within");
    expect(lineOf(tail, "tail: area")).toBe("beyond");
    expect(lineOf(facts({ area: of("area", (i) => (i < 2 ? 1.2 : 1)) }), "tail: area")).toBe("within");
  });

  it("reads a measure with the higher value as better, and a change from 0", () => {
    expect(promotionTest(facts({ length: of("length", () => 1), fill: of("fill", () => 1.2) }), rules).gains[1]!.passes).toBe(true);
    expect(promotionTest(facts({ length: of("length", () => 1), fill: of("fill", () => 0.8) }), rules).decision).toBe("keep");
    const fromZero = facts({ area: Array.from({ length: 40 }, (_, i) => row("area", i, 0, 5)) });
    expect(lineOf(fromZero, "median: area")).toBe("beyond");
  });

  it("needs the gain, the sign test and the interval", () => {
    expect(lineOf(facts({ length: of("length", () => 0.97) }), "gain")).toBe("beyond");
    const few = (n: number): PromotionFacts => facts({ overlaps: of("overlaps", () => 1, 0, n), area: of("area", () => 1, 100, n), length: of("length", () => 0.8, 100, n), fill: of("fill", () => 1, 100, n) });
    // With 5 inputs the sign test gives 1/32 alone. The correction over the two win measures gives 1/16.
    expect(lineOf(few(5), "gain")).toBe("beyond");
    expect(lineOf(few(6), "gain")).toBe("within");
    expect(promotionTest(few(5), { ...rules, wins: [{ measure: "length" }] }).decision).toBe("promote");
  });

  it("never promotes with a fact that is not there", () => {
    const { determinism: _d, time: _t, timeTail: _l, ...bare } = facts();
    const test = promotionTest(bare, rules);
    expect(test.decision).toBe("cannot decide");
    expect(test.noRead).toEqual(["determinism", "time", "time tail"]);
    const hole = facts({ area: good.area.slice(1) });
    expect(promotionTest(hole, rules).noRead).toEqual(["median: area", "tail: area"]);
    expect(promotionTest(hole, rules).lines[2]!.reason).toContain('1 of 40 inputs. The first is "input-0"');
    expect(lineOf(facts({ overlaps: [] }), "hard: overlaps")).toBe("cannot decide");
    expect(lineOf(facts({ length: of("length", () => 1), fill: [] }), "gain")).toBe("cannot decide");
  });

  it("takes the outcome of the time verdict, the time tail and the determinism gate", () => {
    expect(lineOf(facts({}, { time: { outcome: "faster", reason: "" } }), "time")).toBe("within");
    expect(lineOf(facts({}, { time: { outcome: "slower", reason: "" } }), "time")).toBe("beyond");
    expect(lineOf(facts({}, { time: { outcome: "cannot decide", reason: "" } }), "time")).toBe("cannot decide");
    expect(lineOf(facts({}, { timeTail: { outcome: "beyond", reason: "" } }), "time tail")).toBe("beyond");
    expect(lineOf(facts({}, { determinism: { outcome: "block", reason: "" } }), "determinism")).toBe("beyond");
    expect(lineOf(facts({}, { determinism: { outcome: "no read", reason: "" } }), "determinism")).toBe("cannot decide");
  });

  it("rarely promotes a candidate with no real gain", () => {
    // A candidate with noise of 10% and no gain, over 200 corpora. A wrong gain needs a median of 0.95 or better.
    let wrong = 0;
    for (let s = 0; s < 200; s++) {
      const r = random(`promotion/${s}`);
      const noise = (): number => Math.exp((r.next() - 0.5) * 0.4);
      if (promotionTest(facts({ length: of("length", noise), fill: of("fill", noise) }), rules, { runs: 200 }).gains.some((g) => g.passes)) wrong++;
    }
    expect(wrong / 200).toBeLessThanOrEqual(0.05);
  });

  it("refuses a bad rule and a bad row", () => {
    for (const [bad, words] of [
      [{ medianWorse: -1 }, "medianWorse"],
      [{ tailWorse: Number.NaN }, "tailWorse"],
      [{ tailShare: 1 }, "tailShare"],
      [{ gainMin: 0 }, "gainMin"],
      [{ alpha: 1 }, "alpha"],
      [{ wins: [] }, "no win measure"],
    ] as const) expect(() => promotionTest(facts(), { ...rules, ...bad })).toThrow(words);
    expect(() => promotionTest({ rows: [row("area", 0, 1, 1), row("area", 0, 1, 1)] }, rules)).toThrow("comes twice");
    expect(() => promotionTest({ rows: [row("area", 0, 1, -1)] }, rules)).toThrow("not -1");
  });
});
