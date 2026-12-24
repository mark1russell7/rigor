import { describe, expect, it } from "vitest";
import type { GateOutcome } from "./gate.ts";
import { readTwice, secondRounds } from "./second-read.ts";

/** A gate that gives the outcomes of the list in turn, and keeps the rounds of each read. */
function scripted(...outcomes: GateOutcome[]): { read: (rounds: number) => GateOutcome; rounds: number[] } {
  const rounds: number[] = [];
  return { rounds, read: (count) => outcomes[rounds.push(count) - 1]! };
}
const outcomeOf = (outcome: GateOutcome): GateOutcome => outcome;

describe("secondRounds", () => {
  it("gives two times the rounds only after a no read", () => {
    expect(secondRounds("no read", 12)).toBe(24);
    expect(secondRounds("pass", 12)).toBeUndefined();
    expect(secondRounds("block", 12)).toBeUndefined();
  });

  it.each([0, -1, 1.5, Number.NaN])("refuses %s rounds", (rounds) => {
    expect(() => secondRounds("no read", rounds)).toThrow(/whole number of 1 or more/);
  });
});

describe("readTwice", () => {
  it.each<[GateOutcome]>([["pass"], ["block"]])("keeps a first %s, and starts no second read", async (outcome) => {
    const gate = scripted(outcome, outcome === "pass" ? "block" : "pass");
    expect(await readTwice<GateOutcome>(gate.read, { rounds: 8, outcomeOf })).toEqual({ read: outcome, rounds: 8 });
    expect(gate.rounds).toEqual([8]);
  });

  it.each<[GateOutcome]>([["pass"], ["block"], ["no read"]])("gives the second read after a no read: %s, with no third read", async (outcome) => {
    const gate = scripted("no read", outcome, "pass");
    expect(await readTwice<GateOutcome>(gate.read, { rounds: 8, outcomeOf })).toEqual({ read: outcome, rounds: 16, first: "no read" });
    expect(gate.rounds).toEqual([8, 16]);
  });

  it("gives the first read to the second read", async () => {
    const seen: unknown[] = [];
    await readTwice<GateOutcome>((_rounds, first) => (seen.push(first), "no read"), { rounds: 8, outcomeOf });
    expect(seen).toEqual([undefined, "no read"]);
  });

  it("starts no second read when more rounds cannot decide", async () => {
    const gate = scripted("no read", "pass");
    expect(await readTwice<GateOutcome>(gate.read, { rounds: 8, outcomeOf, canDecide: () => false })).toEqual({ read: "no read", rounds: 8 });
    expect(gate.rounds).toEqual([8]);
  });

  it("gives an error of a read to the caller, and refuses bad rounds before the first read", async () => {
    let reads = 0;
    const broken = (): GateOutcome => {
      reads++;
      throw new Error("the child broke");
    };
    await expect(readTwice<GateOutcome>(broken, { rounds: 8, outcomeOf })).rejects.toThrow("the child broke");
    expect(reads).toBe(1);
    await expect(readTwice<GateOutcome>(broken, { rounds: 0, outcomeOf })).rejects.toThrow(/whole number/);
    expect(reads).toBe(1);
  });
});
