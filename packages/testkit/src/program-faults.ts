/**
 * Faults for a program that a test replaces with a function, for example the command-line client of a service.
 *
 * No proxy can stand between a test and a program. So this module applies a fault plan of rigor-chaos to the answers of a fake
 * program. The connection `i` of the plan is the call `i` of the program, from 0. Only a fault of the direction `down` acts, and it
 * acts on the whole answer, so its point in the stream does not count.
 */
import { type Fault, type FaultPlan, faultsOf } from "@mark1russell7/rigor-chaos";

/** The result of one run of a program. */
export interface ProgramResult {
  /** The exit code. It is null for a run that a signal stopped. */
  readonly code: number | null;
  readonly stdout: string;
  readonly stderr: string;
}

/** The options of `faultedProgram`. */
export interface FaultedProgramOptions {
  /** The result of a call with a `cut`, a `reset` or an `answer`, as the real program writes it. The default has the exit code 1 and a short text. */
  readonly failed?: (fault: Fault) => ProgramResult;
  /** The wait of a `delay` or of a `stall`. The default waits with a timer. */
  readonly wait?: (ms: number) => Promise<void>;
}

const failedRun = (fault: Fault): ProgramResult => ({ code: 1, stdout: "", stderr: fault.kind === "answer" ? `HTTP ${String(fault.status)}` : "read: connection reset by peer" });
const timer = (ms: number): Promise<void> => new Promise((done) => void setTimeout(done, ms));

/**
 * This function gives a fake program that applies the faults of a plan to the answer of each call. The second argument of the fake is
 * the number of the call. With no number, the fake counts its calls. It throws a `RangeError` for a fault that a whole answer cannot
 * have, for example `reorder`. So a plan does not pass with a fault that did not occur.
 */
export function faultedProgram(
  plan: FaultPlan,
  answer: (args: readonly string[]) => ProgramResult | Promise<ProgramResult>,
  options: FaultedProgramOptions = {},
): (args: readonly string[], call?: number) => Promise<ProgramResult> {
  const { failed = failedRun, wait = timer } = options;
  if ((plan.windows ?? []).length > 0) throw new RangeError("faultedProgram: a call of a program has no window of time. Give each fault a connection.");
  for (const fault of plan.faults) {
    if (fault.direction !== "down") throw new RangeError("faultedProgram: a fault acts on the answer of a call, so its direction is down.");
    if (!["delay", "stall", "cut", "reset", "answer"].includes(fault.kind)) throw new RangeError(`faultedProgram: a whole answer cannot have the fault ${fault.kind}.`);
  }
  let calls = 0;
  return async (args, call = calls) => {
    calls = call + 1;
    for (const fault of faultsOf(plan, call)) {
      if (fault.kind === "delay" || fault.kind === "stall") await wait(fault.ms);
      else return failed(fault);
    }
    return answer(args);
  };
}
