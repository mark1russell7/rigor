// This test reads the source as text. The mutation lane does not start it, because Stryker adds code to each mutated file.
import { readFileSync } from "node:fs";
import { expect, it } from "vitest";

it("the response modules have no Node import, no clock and no Math.random in their source", () => {
  for (const file of ["response.ts", "response-parse.ts", "response-fit.ts"]) {
    const source = readFileSync(new URL(file, import.meta.url), "utf8").replace(/\/\*\*[\s\S]*?\*\//g, "");
    expect(source).not.toMatch(/from "node:|require\(|process\.|Math\.random\(|Date\.|new Date|performance\./);
  }
});
