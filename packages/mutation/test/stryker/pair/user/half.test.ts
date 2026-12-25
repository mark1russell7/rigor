// A test on `node:test`. The Vitest config of the lane gives it the stand-in, so Stryker can start it.
import assert from "node:assert/strict";
import { test } from "node:test";
import { half } from "../lib/half.ts";

test("halves a number", () => assert.equal(half(6), 3));
