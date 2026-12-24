import { runInNewContext } from "node:vm";
import { describe, expect, it } from "vitest";
import { type ScreenPage, ScreenWidthError, expectScreenWidth, screenWidthFaults } from "./screen.ts";

/** A page with the layout width `innerWidth`. It gets only the text of the function, as a browser does. */
const pageOf = (innerWidth: number): ScreenPage => ({
  evaluate: async (read) => runInNewContext(`(${read.toString()})()`, { innerWidth }) as number,
});

describe("expectScreenWidth", () => {
  it("gives the width of a page with the layout that the check asked for", async () => {
    await expect(expectScreenWidth(pageOf(390), 390)).resolves.toBe(390);
  });

  it("rejects for the smallest window of Chrome: a layout of 500 px for a screen of 390 px", async () => {
    const error = await expectScreenWidth(pageOf(500), 390).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ScreenWidthError);
    expect(error).toMatchObject({ name: "ScreenWidthError", width: 390, innerWidth: 500 });
    expect((error as Error).message).toBe("the page: the layout is 500 px wide, not 390 px. The picture can have the right width, because the browser can cut it.");
  });

  it("refuses a width that is not a whole number of 1 or more", async () => {
    for (const width of [0, 390.5, Number.NaN]) await expect(expectScreenWidth(pageOf(390), width)).rejects.toThrow(RangeError);
  });
});

describe("screenWidthFaults", () => {
  it("gives a fault for each shot of a report with a different width or with no width", () => {
    const shots = [
      { name: "phone", width: 390, innerWidth: 500 },
      { name: "desk", width: 1280, innerWidth: 1280 },
      { name: "old", width: 390 },
    ];
    expect(screenWidthFaults(shots)).toEqual([
      "phone: the layout is 500 px wide, not 390 px. The picture can have the right width, because the browser can cut it.",
      "old: the report has no innerWidth for the width of 390 px, so it does not show the layout.",
    ]);
    expect(screenWidthFaults([])).toEqual([]);
    expect(() => screenWidthFaults([{ name: "a", width: -1, innerWidth: 1 }])).toThrow(RangeError);
  });
});
