/**
 * A fake of IndexedDB and of the locks of a browser, for tests in Node.js. It has no dependency.
 *
 * - The databases are in memory. They have stores with a key path or with given keys, versions, and transactions that undo their writes.
 * - A value goes in and out as a copy, as in a browser. The keys have the order of IndexedDB: numbers, dates, strings, lists.
 * - It has no index, no cursor, no key range and no key generator. `createObjectStore` throws for a key generator.
 *
 * The answers use the real `setImmediate`, so fake timers of a test runner do not stop them.
 */

// The turn of the event loop, before a test replaces the timers.
const turn = setImmediate;

/** A key of a store. */
export type FakeKey = number | string | Date | readonly FakeKey[];

type KeyPath = string | readonly string[] | null;
type Rows = Map<string, { readonly key: FakeKey; readonly value: unknown }>;
interface Table {
  readonly keyPath: KeyPath;
  rows: Rows;
}
interface Base {
  version: number;
  readonly tables: Map<string, Table>;
}
type Handler = ((event: { readonly type: string; readonly target: unknown }) => void) | null;

/** One request. */
export interface FakeDbRequest {
  readonly result: unknown;
  readonly error: Error | null;
  onsuccess: Handler;
  onerror: Handler;
}

/** The request of `open`. */
export interface FakeOpenRequest extends FakeDbRequest {
  onupgradeneeded: ((event: { readonly type: string; readonly target: unknown; readonly oldVersion: number; readonly newVersion: number }) => void) | null;
}

/** One store in a transaction. */
export interface FakeObjectStore {
  readonly name: string;
  readonly keyPath: KeyPath;
  put(value: unknown, key?: FakeKey): FakeDbRequest;
  /** This method stores a new value. A key that the store has is an error, and it aborts the transaction. */
  add(value: unknown, key?: FakeKey): FakeDbRequest;
  get(key: FakeKey): FakeDbRequest;
  getAll(): FakeDbRequest;
  getAllKeys(): FakeDbRequest;
  count(): FakeDbRequest;
  delete(key: FakeKey): FakeDbRequest;
  clear(): FakeDbRequest;
}

/** A transaction. It ends after its last request, and it undoes its writes when a request fails. */
export interface FakeTransaction {
  readonly mode: string;
  readonly error: Error | null;
  oncomplete: Handler;
  onabort: Handler;
  onerror: Handler;
  objectStore(name: string): FakeObjectStore;
  abort(): void;
}

/** An open database. */
export interface FakeDatabase {
  readonly name: string;
  readonly version: number;
  readonly objectStoreNames: readonly string[];
  createObjectStore(name: string, options?: { readonly keyPath?: KeyPath; readonly autoIncrement?: boolean }): FakeObjectStore;
  deleteObjectStore(name: string): void;
  transaction(stores: string | readonly string[], mode?: "readonly" | "readwrite"): FakeTransaction;
  close(): void;
}

/** The databases of one browser. */
export interface FakeIndexedDb {
  /** With `true`, each write fails with `QuotaExceededError`, as on a device with no room. */
  full: boolean;
  open(name: string, version?: number): FakeOpenRequest;
  deleteDatabase(name: string): FakeDbRequest;
  /** This method gives a copy of the values of a store, in the order of the keys. A test reads it with no transaction. */
  rows(name: string, store: string): unknown[];
}

const named = (name: string, message: string): Error => Object.assign(new Error(message), { name });
const copy = <T>(value: T): T => structuredClone(value);

/** This function gives the text of a key, and throws for a value that is not a key. */
function keyText(key: unknown): string {
  if (typeof key === "string") return `s${JSON.stringify(key)}`;
  if (typeof key === "number" && !Number.isNaN(key)) return `n${String(key)}`;
  if (key instanceof Date && !Number.isNaN(key.getTime())) return `d${String(key.getTime())}`;
  if (Array.isArray(key)) return `[${key.map(keyText).join(",")}]`;
  throw named("DataError", "The value is not a key of IndexedDB.");
}

const rank = (key: FakeKey): number => (typeof key === "number" ? 0 : key instanceof Date ? 1 : typeof key === "string" ? 2 : 3);

/** This function gives the order of two keys: below zero, zero or above zero. */
export function compareKeys(a: FakeKey, b: FakeKey): number {
  if (rank(a) !== rank(b)) return rank(a) - rank(b);
  if (Array.isArray(a) && Array.isArray(b)) {
    for (let i = 0; i < Math.min(a.length, b.length); i += 1) {
      const one = compareKeys(a[i] as FakeKey, b[i] as FakeKey);
      if (one !== 0) return one;
    }
    return a.length - b.length;
  }
  return a < b ? -1 : a > b ? 1 : 0;
}

const sorted = (rows: Rows): { readonly key: FakeKey; readonly value: unknown }[] => [...rows.values()].toSorted((a, b) => compareKeys(a.key, b.key));

/** This function reads the key of a value at a key path. */
function keyAt(value: unknown, path: string | readonly string[]): FakeKey {
  if (typeof path !== "string") return path.map((one) => keyAt(value, one));
  return path.split(".").reduce<unknown>((at, name) => (at as Record<string, unknown> | null | undefined)?.[name], value) as FakeKey;
}

/** This function makes the databases of one browser. Give the result to the code as `indexedDB`. */
export function fakeIndexedDb(): FakeIndexedDb {
  const bases = new Map<string, Base>();
  const db: FakeIndexedDb = { full: false, open, deleteDatabase, rows: (name, store) => copy(sorted(tableOf(bases.get(name), store).rows).map((row) => row.value)) };

  function tableOf(base: Base | undefined, store: string): Table {
    const table = base?.tables.get(store);
    if (table === undefined) throw named("NotFoundError", `The database has no store ${store}.`);
    return table;
  }

  function begin(base: Base, names: readonly string[] | undefined, mode: string, after?: (error: Error | null) => void): FakeTransaction & { readonly start: () => void } {
    const before = new Map([...base.tables].map(([name, table]) => [name, new Map(table.rows)]));
    let waiting = 0;
    let ended = false;
    let error: Error | null = null;
    const end = (): void => {
      if (ended || waiting > 0) return;
      ended = true;
      transaction.oncomplete?.({ type: "complete", target: transaction });
      after?.(null);
    };
    const undo = (cause: Error | null): void => {
      if (ended) return;
      ended = true;
      error = cause;
      for (const [name, rows] of before) {
        const table = base.tables.get(name);
        if (table !== undefined) table.rows = rows;
      }
      turn(() => {
        transaction.onabort?.({ type: "abort", target: transaction });
        after?.(cause ?? named("AbortError", "The transaction was aborted."));
      });
    };
    const ask = (act: () => unknown, writes: boolean): FakeDbRequest => {
      if (ended) throw named("TransactionInactiveError", "The transaction has ended.");
      if (writes && mode === "readonly") throw named("ReadOnlyError", "The transaction is read-only.");
      const request = { result: undefined as unknown, error: null as Error | null, onsuccess: null as Handler, onerror: null as Handler };
      waiting += 1;
      turn(() => {
        waiting -= 1;
        if (ended) return;
        try {
          if (writes && db.full) throw named("QuotaExceededError", "The device has no room.");
          request.result = act();
        } catch (cause) {
          request.error = cause as Error;
          request.onerror?.({ type: "error", target: request });
          transaction.onerror?.({ type: "error", target: request });
          undo(cause as Error);
          return;
        }
        request.onsuccess?.({ type: "success", target: request });
        turn(end);
      });
      return request;
    };
    const objectStore = (name: string): FakeObjectStore => {
      if (names !== undefined && !names.includes(name)) throw named("NotFoundError", `The transaction does not name the store ${name}.`);
      const table = tableOf(base, name);
      const write = (value: unknown, given: FakeKey | undefined, isNew: boolean): FakeDbRequest => {
        if ((table.keyPath === null) !== (given !== undefined)) throw named("DataError", table.keyPath === null ? "The store has no key path, so give a key." : "The store has a key path, so give no key.");
        const kept = copy(value);
        const key = copy(table.keyPath === null ? (given as FakeKey) : keyAt(kept, table.keyPath));
        const text = keyText(key);
        return ask(() => {
          if (isNew && table.rows.has(text)) throw named("ConstraintError", `The store ${name} has the key ${text}.`);
          table.rows.set(text, { key, value: kept });
          return copy(key);
        }, true);
      };
      return {
        name,
        keyPath: table.keyPath,
        put: (value, key) => write(value, key, false),
        add: (value, key) => write(value, key, true),
        get: (key) => {
          const text = keyText(key);
          return ask(() => copy(table.rows.get(text)?.value), false);
        },
        getAll: () => ask(() => copy(sorted(table.rows).map((row) => row.value)), false),
        getAllKeys: () => ask(() => copy(sorted(table.rows).map((row) => row.key)), false),
        count: () => ask(() => table.rows.size, false),
        delete: (key) => {
          const text = keyText(key);
          return ask(() => void table.rows.delete(text), true);
        },
        clear: () => ask(() => table.rows.clear(), true),
      };
    };
    const transaction: FakeTransaction & { readonly start: () => void } = {
      mode,
      get error() {
        return error;
      },
      oncomplete: null,
      onabort: null,
      onerror: null,
      objectStore,
      abort: () => undo(null),
      // A transaction with no request ends also.
      start: () => void turn(end),
    };
    return transaction;
  }

  function open(name: string, version?: number): FakeOpenRequest {
    const request = { result: undefined as unknown, error: null as Error | null, onsuccess: null as Handler, onerror: null as Handler, onupgradeneeded: null as FakeOpenRequest["onupgradeneeded"] };
    turn(() => {
      const known = bases.get(name);
      const oldVersion = known?.version ?? 0;
      const newVersion = version ?? (oldVersion || 1);
      if (newVersion < oldVersion) {
        request.error = named("VersionError", `The database has the version ${String(oldVersion)}, and ${String(newVersion)} is lower.`);
        request.onerror?.({ type: "error", target: request });
        return;
      }
      const base: Base = known ?? { version: 0, tables: new Map() };
      bases.set(name, base);
      base.version = newVersion;
      const oldTables = [...base.tables];
      let upgrade: ReturnType<typeof begin> | undefined;
      let closed = false;
      const changing = (): NonNullable<typeof upgrade> => {
        if (upgrade === undefined) throw named("InvalidStateError", "Only onupgradeneeded can change the stores.");
        return upgrade;
      };
      const database: FakeDatabase = {
        name,
        version: newVersion,
        get objectStoreNames() {
          return [...base.tables.keys()].toSorted();
        },
        createObjectStore: (store, options = {}) => {
          const running = changing();
          if (options.autoIncrement === true) throw named("NotSupportedError", "The fake has no key generator.");
          if (base.tables.has(store)) throw named("ConstraintError", `The database has the store ${store}.`);
          base.tables.set(store, { keyPath: options.keyPath ?? null, rows: new Map() });
          return running.objectStore(store);
        },
        deleteObjectStore: (store) => {
          changing();
          tableOf(base, store);
          base.tables.delete(store);
        },
        transaction: (stores, mode = "readonly") => {
          if (closed) throw named("InvalidStateError", "The database is closed.");
          const names = typeof stores === "string" ? [stores] : stores;
          for (const store of names) tableOf(base, store);
          const transaction = begin(base, names, mode);
          transaction.start();
          return transaction;
        },
        close: () => void (closed = true),
      };
      request.result = database;
      const done = (error: Error | null): void => {
        upgrade = undefined;
        if (error !== null) {
          // An upgrade that fails leaves the database as it was before.
          if (known === undefined) bases.delete(name);
          base.version = oldVersion;
          base.tables.clear();
          for (const [store, table] of oldTables) base.tables.set(store, table);
          request.result = undefined;
          request.error = error;
          request.onerror?.({ type: "error", target: request });
          return;
        }
        request.onsuccess?.({ type: "success", target: request });
      };
      if (newVersion === oldVersion) return done(null);
      upgrade = begin(base, undefined, "versionchange", done);
      request.onupgradeneeded?.({ type: "upgradeneeded", target: request, oldVersion, newVersion });
      upgrade.start();
    });
    return request;
  }

  function deleteDatabase(name: string): FakeDbRequest {
    const request = { result: undefined as unknown, error: null as Error | null, onsuccess: null as Handler, onerror: null as Handler };
    turn(() => {
      bases.delete(name);
      request.onsuccess?.({ type: "success", target: request });
    });
    return request;
  }

  return db;
}

/** The locks of one tab. Give them to the code as `navigator.locks`. */
export interface FakeTabLocks {
  request<T>(name: string, run: () => Promise<T> | T): Promise<T>;
  /** This method closes the tab: it gives back each lock, and its waits get no lock and no answer. */
  close(): void;
}

/** This function makes the locks of one browser. Each call of the result makes the locks of one tab. A lock goes in turn, by name. */
export function fakeLocks(): () => FakeTabLocks {
  const lines = new Map<string, Promise<void>>();
  return () => {
    let closed = false;
    const held = new Set<() => void>();
    return {
      request: async (name, run) => {
        const before = lines.get(name) ?? Promise.resolve();
        const mine = Promise.withResolvers<void>();
        held.add(mine.resolve);
        lines.set(name, before.then(() => mine.promise));
        await before;
        if (closed) return new Promise<never>(() => undefined);
        try {
          return await run();
        } finally {
          held.delete(mine.resolve);
          mine.resolve();
        }
      },
      close: () => {
        closed = true;
        for (const release of held) release();
      },
    };
  };
}
