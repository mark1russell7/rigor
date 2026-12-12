// The tests of the chunked count of the marked lines of a trace file. The file grows between the counts, and each chunk is
// small, so a chunk ends inside the marker, inside a line and inside a character.
import { appendFileSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { random } from "@mark1russell7/rigor-generators";
import { describe, expect, it } from "vitest";
import { markedLines } from "./marker-count.ts";

const MARKER = "[bailout (kind";

/** The count by the rule of the earlier code: the whole file as one string, split into lines. */
const wholeCount = (text: string): number => text.split("\n").filter((line) => line.includes(MARKER)).length;

const tempFile = (): string => join(mkdtempSync(join(tmpdir(), "marker-count-")), "deopt.txt");

describe("markedLines", () => {
  it("gives 0 before the file exists, then the count of the lines with the marker", () => {
    const path = tempFile();
    const count = markedLines(path, MARKER, 4);
    expect(count()).toBe(0);
    writeFileSync(path, `x ${MARKER} a)\nno mark\n`);
    expect(count()).toBe(1);
    // The marker ends in the next append, so a chunk and a call end inside it.
    appendFileSync(path, `é ${MARKER.slice(0, 6)}`);
    expect(count()).toBe(1);
    appendFileSync(path, `${MARKER.slice(6)} twice ${MARKER}\n`);
    expect(count()).toBe(2);
  });

  it("equals the count of the whole file at each call, for each seed", () => {
    const parts = ["a", " ", "\n", "\r\n", "é", "𝄞", MARKER, MARKER.slice(0, 5), MARKER.slice(5)];
    for (let seed = 1; seed <= 40; seed++) {
      const r = random(seed);
      const path = tempFile();
      const count = markedLines(path, MARKER, r.int(1, 9));
      let text = "";
      for (let call = 0; call < 12; call++) {
        const add = Array.from({ length: r.int(0, 10) }, () => parts[r.below(parts.length)]!).join("");
        appendFileSync(path, add);
        text += add;
        expect(count(), `seed ${seed}`).toBe(wholeCount(text));
      }
    }
  });

  it("refuses a marker that is not printable ASCII and a chunk size that is not a positive integer", () => {
    expect(() => markedLines(tempFile(), "")).toThrow(RangeError);
    expect(() => markedLines(tempFile(), "é")).toThrow(RangeError);
    expect(() => markedLines(tempFile(), "a\nb")).toThrow(RangeError);
    expect(() => markedLines(tempFile(), MARKER, 0)).toThrow(RangeError);
  });
});
