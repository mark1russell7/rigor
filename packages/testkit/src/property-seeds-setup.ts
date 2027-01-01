/**
 * The setup file of new seeds. List `@mark1russell7/rigor-testkit/property-seeds/setup` in `setupFiles` of vitest. When
 * `RIGOR_PROPERTY_SEED` has a run seed, each `fc.assert` of the test files uses a new seed from it. With no value, the file
 * changes nothing, so a usual run keeps the fixed seeds.
 */

import { vi } from "vitest";
import { propertyRunSeed, withRunSeed } from "./property-seeds.ts";

const runSeed = propertyRunSeed();
if (runSeed !== undefined) {
  vi.doMock("fast-check", async (importOriginal) => withRunSeed(await importOriginal<typeof import("fast-check")>(), runSeed));
}
