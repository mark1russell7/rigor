import * as fc from "fast-check";
import { describe, expect, it, vi } from "vitest";
import { compareKeys, fakeIndexedDb, fakeLocks } from "./indexed-db.js";
import type { FakeDatabase, FakeDbRequest, FakeIndexedDb, FakeKey, FakeTransaction } from "./indexed-db.js";

const answer = <T>(request: FakeDbRequest): Promise<T> =>
  new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result as T);
    request.onerror = () => reject(request.error as Error);
  });
const ended = (transaction: FakeTransaction): Promise<string> =>
  new Promise((resolve) => {
    transaction.oncomplete = () => resolve("complete");
    transaction.onabort = () => resolve(`abort ${transaction.error?.name ?? ""}`);
  });
const openShelf = (db: FakeIndexedDb, version = 1, upgrade?: (base: FakeDatabase) => void): Promise<FakeDatabase> => {
  const request = db.open("shelf", version);
  request.onupgradeneeded = () => (upgrade ?? ((base: FakeDatabase) => void base.createObjectStore("parts", { keyPath: ["file", "at"] })))(request.result as FakeDatabase);
  return answer(request);
};

describe("fakeIndexedDb", () => {
  it("keeps copies of the values, in the order of the keys", async () => {
    const db = fakeIndexedDb();
    const base = await openShelf(db);
    const transaction = base.transaction("parts", "readwrite");
    const part = { file: "a", at: 10, bytes: new Uint8Array([1]) };
    for (const at of [10, 9, 100]) transaction.objectStore("parts").put({ ...part, at });
    part.bytes[0] = 7;
    expect(await ended(transaction)).toBe("complete");
    const read = base.transaction(["parts"]).objectStore("parts");
    expect(await answer(read.getAllKeys())).toEqual([["a", 9], ["a", 10], ["a", 100]]);
    const next = base.transaction("parts").objectStore("parts");
    expect(await answer(next.get(["a", 9]))).toEqual({ file: "a", at: 9, bytes: new Uint8Array([1]) });
    expect(db.rows("shelf", "parts")).toHaveLength(3);
  });

  it("undoes the writes of a transaction that fails", async () => {
    const db = fakeIndexedDb();
    const base = await openShelf(db);
    const first = base.transaction("parts", "readwrite");
    first.objectStore("parts").put({ file: "a", at: 1 });
    await ended(first);
    const second = base.transaction("parts", "readwrite");
    second.objectStore("parts").put({ file: "b", at: 1 });
    second.objectStore("parts").add({ file: "a", at: 1 });
    expect(await ended(second)).toBe("abort ConstraintError");
    expect(db.rows("shelf", "parts")).toEqual([{ file: "a", at: 1 }]);
    db.full = true;
    const third = base.transaction("parts", "readwrite");
    third.objectStore("parts").clear();
    expect(await ended(third)).toBe("abort QuotaExceededError");
    expect(db.rows("shelf", "parts")).toHaveLength(1);
  });

  it("changes the stores only in an upgrade", async () => {
    const db = fakeIndexedDb();
    const one = await openShelf(db);
    expect(() => one.createObjectStore("more")).toThrow("Only onupgradeneeded");
    const same = await openShelf(db, 1, () => expect.fail("no upgrade"));
    expect(same.objectStoreNames).toEqual(["parts"]);
    const two = await openShelf(db, 2, (base) => {
      base.deleteObjectStore("parts");
      base.createObjectStore("notes").put("text", 5);
    });
    expect([two.objectStoreNames, db.rows("shelf", "notes")]).toEqual([["notes"], ["text"]]);
    await expect(openShelf(db, 1)).rejects.toThrow("is lower");
  });

  it("leaves the database as it was when an upgrade fails", async () => {
    const db = fakeIndexedDb();
    await openShelf(db);
    db.full = true;
    await expect(openShelf(db, 2, (base) => void base.createObjectStore("notes").put("text", 5))).rejects.toThrow("no room");
    db.full = false;
    expect((await openShelf(db, 1)).objectStoreNames).toEqual(["parts"]);
  });

  it("refuses the uses that a browser refuses", async () => {
    const db = fakeIndexedDb();
    const base = await openShelf(db);
    const reads = base.transaction("parts");
    expect(() => reads.objectStore("parts").put({ file: "a", at: 1 })).toThrow("read-only");
    expect(() => reads.objectStore("other")).toThrow("does not name");
    expect(await ended(reads)).toBe("complete");
    expect(() => reads.objectStore("parts").getAll()).toThrow("has ended");
    const writes = base.transaction("parts", "readwrite").objectStore("parts");
    expect(() => writes.put({ file: "a" })).toThrow("not a key");
    expect(() => writes.put({ file: "a", at: 1 }, "k")).toThrow("give no key");
    base.close();
    expect(() => base.transaction("parts")).toThrow("closed");
  });

  it("answers while the timers of the test are fake", async () => {
    vi.useFakeTimers();
    try {
      expect((await openShelf(fakeIndexedDb())).version).toBe(1);
    } finally {
      vi.useRealTimers();
    }
  });
});

describe("compareKeys", () => {
  const key = fc.letrec<{ key: FakeKey }>((tie) => ({
    key: fc.oneof({ maxDepth: 2 }, fc.integer(), fc.string(), fc.date({ noInvalidDate: true }), fc.array(tie("key"), { maxLength: 3 })),
  })).key;

  it("is a total order: it has a sign for each turn, and it is transitive", async () => {
    await fc.assert(
      fc.property(key, key, key, (a, b, c) => {
        expect(Math.sign(compareKeys(a, b)) + Math.sign(compareKeys(b, a))).toBe(0);
        const [x, y, z] = [a, b, c].toSorted(compareKeys) as [FakeKey, FakeKey, FakeKey];
        expect([compareKeys(x, y) <= 0, compareKeys(y, z) <= 0, compareKeys(x, z) <= 0]).toEqual([true, true, true]);
      }),
    );
  });

  it("has numbers, dates, strings and lists in turn", () => {
    expect([["a"], "a", new Date(0), 2, 10, []].toSorted(compareKeys)).toEqual([2, 10, new Date(0), "a", [], ["a"]]);
  });
});

describe("fakeLocks", () => {
  it("gives a lock in turn, and a closed tab gives it back", async () => {
    const tab = fakeLocks();
    const [one, two, three] = [tab(), tab(), tab()];
    const seen: string[] = [];
    void one.request("upload", () => (seen.push("one"), new Promise<never>(() => undefined)));
    const waits = two.request("upload", () => seen.push("two"));
    void three.request("upload", () => seen.push("three"));
    expect(await one.request("other", () => "free")).toBe("free");
    expect(seen).toEqual(["one"]);
    three.close();
    one.close();
    expect(await waits).toBe(2);
    await new Promise((done) => setTimeout(done, 5));
    expect(seen).toEqual(["one", "two"]);
  });

  it("gives the lock back after an error", async () => {
    const tab = fakeLocks()();
    await expect(tab.request("a", () => Promise.reject(new Error("no")))).rejects.toThrow("no");
    expect(await tab.request("a", () => 1)).toBe(1);
  });
});
