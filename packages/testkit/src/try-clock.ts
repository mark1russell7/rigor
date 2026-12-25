/** The clock of a limit. A clock of `@mark1russell7/algebra/clock` fits it. */
export interface TryClock {
  /** This method calls `run` after `ms`, and gives the function that stops the call. */
  after(ms: number, run: () => void): () => void;
}

/** The timer of Node.js. It does not hold the process. */
export const TIMER: TryClock = {
  after(ms, run) {
    const timer = setTimeout(run, ms);
    timer.unref();
    return () => clearTimeout(timer);
  },
};
