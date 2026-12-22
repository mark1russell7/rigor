/**
 * The setup file of the trace. List `@mark1russell7/rigor-testkit/test-inputs/setup` in `setupFiles` of vitest. When
 * `CI_TEST_INPUTS` names a folder, each test file writes a record of the files that it reads, and its Node.js children
 * write their records. With no value, the file wraps nothing.
 */

import { afterAll, expect } from "vitest";
import { pathFromRoot, testInputsSettings, traceChildren, traceInputs, writeTestInputs } from "./test-inputs.ts";

const settings = testInputsSettings();
const testPath = expect.getState().testPath;
if (settings !== undefined && testPath !== undefined) {
  const test = pathFromRoot(settings.root, testPath);
  if (test === undefined) throw new Error(`The test file ${testPath} is not in the root ${settings.root}.`);
  const trace = traceInputs(settings.root);
  trace.clear();
  const extension = import.meta.url.endsWith(".ts") ? "ts" : "js";
  traceChildren(process.env, settings, test, new URL(`./test-inputs-child.${extension}`, import.meta.url).href);
  afterAll(() => {
    writeTestInputs(settings.folder, test, trace);
  });
}
