/**
 * The trace of a child process of a test, or of a test process of `node --test`. Load it with `node --import`. It does
 * nothing when `CI_TEST_INPUTS` has no value. It imports only `node:` modules.
 */

import { traceChild } from "./test-inputs.ts";

traceChild(import.meta.url);
