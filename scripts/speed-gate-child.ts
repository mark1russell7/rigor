// One child of the speed gate (scripts/speed-gate.ts). It times one case with the code of the folder where it starts, and prints one JSON line.
//
//   node scripts/speed-gate-child.ts --case "sha256Hex of 64 KiB" [--slow 2]

import { speedChild } from "../packages/bench/src/speed-gate.ts";
import { SPEED_CASES } from "./speed-gate-cases.ts";

// A sample of 40 ms, not of 10 ms. One call of "coveringArray of 8 dimensions" takes approximately 7 ms, so 9 samples of 10 ms
// are 18 calls in 135 ms. One burst of a different program on the runner then moves the median of the child, and the flip arm gave a no read.
process.stdout.write(`${await speedChild(process.argv.slice(2), SPEED_CASES, { targetMs: 40 })}\n`);
