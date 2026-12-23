// The speed gate of rigor-generators and rigor-statistics: the hot functions of the base commit against those of this checkout,
// each child in a fresh process. A function that takes more than 1.5 times the time of the base blocks the pull request.
// ci.yml starts it: timed runs go to CI, not to a shared computer.
//
//   node scripts/speed-gate.ts --base <commit> --dir <new folder> [--rounds 16] [--case <id>]

import { fileURLToPath } from "node:url";
import { speedGateCli } from "../packages/bench/src/speed-gate.ts";
import { SPEED_CASES } from "./speed-gate-cases.ts";

process.exitCode = await speedGateCli(process.argv.slice(2), {
  gate: "hot-functions",
  title: "Speed gate of the hot functions",
  cases: Object.keys(SPEED_CASES),
  command: [process.execPath, fileURLToPath(new URL("speed-gate-child.ts", import.meta.url))],
  repo: fileURLToPath(new URL("..", import.meta.url)),
});
