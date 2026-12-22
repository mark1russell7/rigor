/**
 * The setup file of the time limit. List `@mark1russell7/rigor-testkit/property-limit/setup` in `setupFiles` of vitest.
 * Then each `fc.assert` of the test file stops after the limit, and a stop is a failure. The environment variable
 * `RIGOR_PROPERTY_TIME_LIMIT_MS` sets the limit in milliseconds. The default is 10000.
 */

import { applyPropertyTimeLimit } from "./property-limit.ts";

applyPropertyTimeLimit();
