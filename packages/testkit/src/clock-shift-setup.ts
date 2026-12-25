/**
 * The preload of the clock shift. A Node.js process that loads this module, for example with `--import`, moves its clocks by the days
 * of the variable `RIGOR_CLOCK_SHIFT_DAYS`. `clockShiftEnv` gives the environment that loads it in each Node.js process of a command.
 */
import { shiftClocksFromEnv } from "./clock-shift.ts";

shiftClocksFromEnv();
