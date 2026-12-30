// The bench of canonicalJson: the frozen copy of version 0.2.3 (commit 90722e8) against canonicalJson of this checkout, each arm
// in a fresh process. The workflow bench-canonical.yml starts it. The exit code is 1 when the interval of the ratio reaches above 0.96,
// thus a change that loses most of the gain is red too. The worst of 19 good runs on five types of processor had the ratio 0.918.
//
//   node scripts/bench-canonical.ts --rounds 12 --out bench-canonical.json

import { runArmBench } from "./bench-arms.ts";

process.exitCode = await runArmBench(
  { child: "scripts/bench-canonical-child.ts", base: "0.2.3", next: "new", work: "10 passes over 3000 records", out: "bench-canonical.json", highest: 0.96 },
  process.argv.slice(2),
);
