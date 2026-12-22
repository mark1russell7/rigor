// One child of the speed gate (scripts/speed-gate.ts). It times one case with the code of the folder where it starts, and prints one JSON line.
//
//   node scripts/speed-gate-child.ts --case "sha256Hex of 64 KiB" [--slow 2]

import { speedChild } from "../packages/bench/src/speed-gate.ts";
import { SPEED_CASES } from "./speed-gate-cases.ts";

process.stdout.write(`${await speedChild(process.argv.slice(2), SPEED_CASES)}\n`);
