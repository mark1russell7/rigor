// The test of a different package. It finds double.ts by the same relative path in the repository and in the copies.
import { expect, it } from "vitest";
import { double } from "../lib/double.ts";

it("doubles a number", () => {
  expect(double(3)).toBe(6);
});
