/**
 * The type of the end of a child. The entry `/child` and the module `process.ts` import it from this module. This module
 * imports nothing, so these two modules have no import cycle. This module is not an entry of the package.
 */

/** The end of a child: its exit code, or the signal that stopped it. */
export interface ChildExit {
  readonly code: number | null;
  readonly signal: NodeJS.Signals | null;
}
