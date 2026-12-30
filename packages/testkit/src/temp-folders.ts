/**
 * The temporary folders of a test. Each call of `folder` makes a new empty folder, and `removeAll` removes each of them.
 *
 * - With `after`, the fixture gives `removeAll` to a hook of the test framework, for example `afterEach`. The hook runs
 *   after a failed test too, so no folder stays behind.
 * - The path is the real path. On macOS the system folder is a link, and on Windows its name can have the short 8.3 form.
 *   Code under test that resolves a path thus gives the same text as the test.
 * - `folderFixture` of the entry `/folder-fixture` copies a tree and undoes the writes of each test.
 *
 * The entry imports only `node:` modules, and it imports no test framework.
 */
import { mkdtempSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

/** The options of `tempFolders`. */
export interface TempFoldersOptions {
  /** The start of the name of each folder. The default is `test-`. */
  readonly prefix?: string;
  /** The folder that gets the new folders. The default is the temporary folder of the system. */
  readonly parent?: string;
  /**
   * The hook that starts `removeAll`, for example `afterEach` or `afterAll` of Vitest or of `node:test`. With no hook,
   * the caller starts `removeAll`.
   */
  readonly after?: (removeAll: () => void) => unknown;
}

/** The temporary folders of one test file. */
export interface TempFolders {
  /** This function makes a new empty folder and gives its real path. */
  folder(): string;
  /** This function gives the path of a file in a new empty folder. It does not make the file. */
  file(name: string): string;
  /**
   * This function removes each folder that the fixture made. It tries each folder, and then it throws an `AggregateError`
   * that names the folders that stay.
   */
  removeAll(): void;
}

/** This function makes a fixture of temporary folders. It makes no folder before the first call of `folder` or `file`. */
export function tempFolders(options: TempFoldersOptions = {}): TempFolders {
  const prefix = options.prefix ?? "test-";
  const made: string[] = [];
  const folder = (): string => {
    const path = realpathSync.native(mkdtempSync(join(options.parent ?? tmpdir(), prefix)));
    made.push(path);
    return path;
  };
  const removeAll = (): void => {
    const errors: unknown[] = [];
    const left: string[] = [];
    for (const path of made.splice(0)) {
      try {
        // On Windows, a program that just ended can hold a file for a short time
        rmSync(path, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
      } catch (error) {
        errors.push(error);
        left.push(path);
      }
    }
    if (left.length > 0) {
      // The next call tries these folders again
      made.push(...left);
      throw new AggregateError(errors, `The fixture did not remove ${left.join(", ")}.`);
    }
  };
  options.after?.(removeAll);
  return { folder, file: (name) => join(folder(), name), removeAll };
}
