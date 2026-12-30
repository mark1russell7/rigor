// The bench of sha256Hex: node:crypto against the portable code, through canonicalHash, each arm in a fresh process. The portable
// code is slower, and that is no fault. The workflow bench-sha256.yml starts it.
//
//   node scripts/bench-sha256.ts --rounds 12 --out bench-sha256.json

import { runArmBench } from "./bench-arms.ts";

process.exitCode = await runArmBench(
  { child: "scripts/bench-sha256-child.ts", base: "native", next: "portable", work: "5 passes over 2000 documents", out: "bench-sha256.json", redWhenSlower: false },
  process.argv.slice(2),
);
