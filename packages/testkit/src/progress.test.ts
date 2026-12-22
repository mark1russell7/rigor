import { random } from "@mark1russell7/rigor-generators";
import { describe, expect, it } from "vitest";
import { progressSummary } from "./progress.ts";
import { parseProgress } from "./stop-point.ts";

const cut = (bytes: Uint8Array, next: () => number): Uint8Array[] => {
  const chunks: Uint8Array[] = [];
  for (let at = 0; at < bytes.length; ) {
    const end = at + next();
    chunks.push(bytes.subarray(at, end));
    at = end;
  }
  return chunks;
};
const text = [
  `{"step":0,"label":"vor dem Schließen"}`,
  `{"step":1}`,
  "",
  `not a line`,
  `{"step":-1}`,
  `{"step":2,"label":"中𝄞","stop":true}`,
  `{"step":3,"label":"after"}`,
  `{"step":4,"label":"中`,
].join("\n");
const bytes = new TextEncoder().encode(text);

describe("progressSummary", () => {
  it("gives the count, the last line and the stop of parseProgress for each size of the chunks", async () => {
    const lines = parseProgress(text);
    const expected = { steps: lines.length, last: lines.at(-1), stop: lines.find((line) => line.stop === true) };
    expect(expected).toEqual({ steps: 4, last: { step: 3, label: "after" }, stop: { step: 2, label: "中𝄞", stop: true } });
    for (let size = 1; size <= bytes.length; size++) expect(await progressSummary(cut(bytes, () => size))).toEqual(expected);
    for (let seed = 0; seed < 50; seed++) {
      const draw = random(`progress-${String(seed)}`);
      expect(await progressSummary(cut(bytes, () => draw.int(1, 12)))).toEqual(expected);
    }
  });

  it("gives no step for an empty file, and refuses a line over its limit", async () => {
    expect(await progressSummary([])).toEqual({ steps: 0, last: undefined, stop: undefined });
    await expect(progressSummary([bytes], 20)).rejects.toThrow(RangeError);
  });
});
