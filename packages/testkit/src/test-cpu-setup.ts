/**
 * The setup file of the CPU records. List `@mark1russell7/rigor-testkit/test-cpu/setup` in `setupFiles` of vitest.
 * Then each test that is not concurrent gets a CPU record in its meta data, for `TestCpuReporter`.
 */

import { afterEach, beforeEach } from "vitest";
import { recordTestCpu } from "./test-cpu.ts";

recordTestCpu({ beforeEach, afterEach });
