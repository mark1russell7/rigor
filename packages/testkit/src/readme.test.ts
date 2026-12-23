import { describe, it } from "vitest";
import { markdownExamples } from "./markdown-examples.ts";

const cases = markdownExamples(["README.md"], {
  imports: {
    "@mark1russell7/rigor-testkit/test-plan": "src/test-plan.ts",
    "@mark1russell7/rigor-testkit/warm-pool": "src/warm-pool.ts",
  },
});

describe("the examples of the README", () => {
  for (const example of cases) it(example.name, example.run);
});
