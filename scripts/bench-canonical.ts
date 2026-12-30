// The bench of canonicalJson: the frozen copy of version 0.2.3 (commit 90722e8) against canonicalJson of this checkout, each arm
// in a fresh process. The exit code is 1 when the new code is slower than the frozen copy. The workflow bench-canonical.yml starts it.
//
//   node scripts/bench-canonical.ts --rounds 12 --out bench-canonical.json

import { runArmBench } from "./bench-arms.ts";

process.exitCode = await runArmBench(
  { child: "scripts/bench-canonical-child.ts", base: "0.2.3", next: "new", work: "10 passes over 3000 records", out: "bench-canonical.json", redWhenSlower: true },
  process.argv.slice(2),
);
