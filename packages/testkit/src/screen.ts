/**
 * The check of the layout width of a screenshot. A browser can give a layout of a different width than the check asked
 * for, and the picture does not show it. For example, Chrome with `--headless=new` keeps a window 500 px wide or more. It
 * cuts a picture of `--window-size=390,800` to 390 px, but the page has the layout of 500 px.
 */

/** The part of a page that the check uses. A `Page` of Playwright or of Puppeteer has it. */
export interface ScreenPage {
  /** This function runs `read` in the page and gives its result. */
  evaluate(read: () => number): Promise<number>;
}

/** The width of one screenshot: the width that the check asked for, and the `innerWidth` that the page had. */
export interface ScreenWidth {
  /** The name of the screenshot, for the message. */
  readonly name: string;
  /** The width that the check asked for, in CSS pixels. */
  readonly width: number;
  /** The `innerWidth` of the page. A report with no value is a fault, because it does not show the layout. */
  readonly innerWidth?: number | undefined;
}

/** The page has a layout of a different width than the check asked for. */
export class ScreenWidthError extends Error {
  override readonly name = "ScreenWidthError";
  /** The width that the check asked for, in CSS pixels. */
  readonly width: number;
  /** The `innerWidth` of the page. */
  readonly innerWidth: number;
  constructor(message: string, width: number, innerWidth: number) {
    super(message);
    this.width = width;
    this.innerWidth = innerWidth;
  }
}

function checkWidth(width: number): void {
  if (!Number.isSafeInteger(width) || width < 1) throw new RangeError(`The width of a screen is a whole number of 1 or more, not ${width}.`);
}

/**
 * This function gives the fault of each screenshot of a report whose layout has a different width. An empty list is a
 * pass. A gate that reads a report of an earlier step uses it.
 *
 * @throws RangeError when a width that the check asked for is not a whole number of 1 or more
 */
export function screenWidthFaults(shots: Iterable<ScreenWidth>): string[] {
  const faults: string[] = [];
  for (const { name, width, innerWidth } of shots) {
    checkWidth(width);
    if (innerWidth === undefined) faults.push(`${name}: the report has no innerWidth for the width of ${width} px, so it does not show the layout.`);
    else if (innerWidth !== width) faults.push(`${name}: the layout is ${innerWidth} px wide, not ${width} px. The picture can have the right width, because the browser can cut it.`);
  }
  return faults;
}

/**
 * This function reads `innerWidth` in the page, and rejects when it is not `width`. Call it before each screenshot. It
 * finds the smallest window of Chrome, a zoom, and a page that a harness opened with a different screen.
 *
 * @param page - the page, for example a `Page` of Playwright
 * @param width - the width that the check asked for, in CSS pixels
 * @returns the width of the layout, for the report of the check
 * @throws ScreenWidthError when the layout has a different width
 * @throws RangeError when `width` is not a whole number of 1 or more
 */
export async function expectScreenWidth(page: ScreenPage, width: number): Promise<number> {
  checkWidth(width);
  // The browser gets the text of this function, so it uses no name of this module.
  const innerWidth = await page.evaluate(() => (globalThis as unknown as { readonly innerWidth: number }).innerWidth);
  const [fault] = screenWidthFaults([{ name: "the page", width, innerWidth }]);
  if (fault !== undefined) throw new ScreenWidthError(fault, width, innerWidth);
  return innerWidth;
}
