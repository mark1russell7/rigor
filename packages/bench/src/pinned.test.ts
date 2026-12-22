import { createHash } from "node:crypto";
import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { PINNED_HELP, type PinnedCliIo, pinnedCli } from "./pinned-cli.ts";
import { type PinnedFile, type PinnedManifest, type PinnedStore, ghReleaseStore, pinnedAsset, pinnedGroups, readPinnedManifest, refreshPinned, restorePinned } from "./pinned.ts";

const bytesOf = (text: string): Uint8Array => new TextEncoder().encode(text);
const pin = (name: string, text: string, group: string): PinnedFile => ({ name, url: `https://example.org/${name}`, sha256: createHash("sha256").update(text).digest("hex"), bytes: bytesOf(text).length, group });

const TEXTS: Readonly<Record<string, string>> = { "a.txt": "text a\n", "b.txt": "text b\n", "c.ttf": "font c\n" };
const FILES = [pin("a.txt", TEXTS["a.txt"]!, "words"), pin("b.txt", TEXTS["b.txt"]!, "words"), pin("c.ttf", TEXTS["c.ttf"]!, "fonts")];
const MANIFEST: PinnedManifest = { schema: "pinned/1", repository: "owner/name", store: "pinned-files", files: FILES };

let folder: string;
beforeEach(() => {
  folder = mkdtempSync(join(tmpdir(), "rigor-pinned-"));
});
afterEach(() => rmSync(folder, { recursive: true, force: true }));

/** A store in memory. It records each call. */
function memoryStore(assets: Map<string, Uint8Array> = new Map()): PinnedStore & { readonly calls: string[]; readonly held: Map<string, Uint8Array> } {
  const calls: string[] = [];
  return {
    calls,
    held: assets,
    assets: async () => new Set(assets.keys()),
    download: async (names, dir) => {
      calls.push(`download ${names.length}`);
      for (const name of names) if (assets.has(name)) writeFileSync(join(dir, name), assets.get(name)!);
    },
    upload: async (path) => {
      calls.push(`upload ${basename(path)}`);
      assets.set(basename(path), readFileSync(path));
    },
  };
}

const full = (): ReturnType<typeof memoryStore> => memoryStore(new Map(FILES.map((f) => [pinnedAsset(f), bytesOf(TEXTS[f.name]!)])));

/** A mirror that gives the texts, with a changed text for some files. It counts the fetches. */
function mirror(changed: Readonly<Record<string, Response | Error>> = {}): { fetch: (url: string) => Promise<Response>; urls: string[] } {
  const urls: string[] = [];
  return {
    urls,
    fetch: async (url) => {
      urls.push(url);
      const name = basename(url);
      const other = changed[name];
      if (other instanceof Error) throw other;
      return other ?? new Response(TEXTS[name]);
    },
  };
}

describe("readPinnedManifest", () => {
  it("reads a manifest, and gives the files of the groups in the order of the manifest", () => {
    const manifest = readPinnedManifest(JSON.stringify(MANIFEST));
    expect(manifest).toEqual(MANIFEST);
    expect(pinnedGroups(manifest, ["fonts", "words"]).map((f) => f.name)).toEqual(["a.txt", "b.txt", "c.ttf"]);
    expect(() => pinnedGroups(manifest, ["sounds"])).toThrow(/no file in the group "sounds"/);
    expect(pinnedAsset(FILES[0]!)).toBe(`${FILES[0]!.sha256.slice(0, 16)}-a.txt`);
  });

  it.each([
    [{ ...MANIFEST, schema: "other" }, /the schema is "pinned\/1", not "other"/],
    [null, /the schema/],
    [{ ...MANIFEST, repository: "name" }, /the repository/],
    [{ ...MANIFEST, store: "--all" }, /the tag of a release/],
    [{ ...MANIFEST, files: {} }, /the files are a list/],
    [{ ...MANIFEST, files: [{ ...FILES[0], name: "../a.txt" }] }, /not a plain file name/],
    [{ ...MANIFEST, files: [{ ...FILES[0], name: "-a" }] }, /not a plain file name/],
    [{ ...MANIFEST, files: [FILES[0], FILES[0]] }, /in the manifest 2 times/],
    [{ ...MANIFEST, files: [{ ...FILES[0], sha256: "ab" }] }, /64 lowercase hex/],
    [{ ...MANIFEST, files: [{ ...FILES[0], bytes: 0 }] }, /the size of "a.txt"/],
    [{ ...MANIFEST, files: [{ ...FILES[0], url: "http://example.org/a" }] }, /an https address/],
    [{ ...MANIFEST, files: [{ ...FILES[0], group: "a b" }] }, /one word/],
  ])("refuses a manifest that is not correct (%#)", (manifest, message) => {
    expect(() => readPinnedManifest(JSON.stringify(manifest))).toThrow(message);
  });
});

describe("restorePinned", () => {
  it("gets only the missing files of the groups, and gives the hashes for the record", async () => {
    const store = full();
    writeFileSync(join(folder, "a.txt"), TEXTS["a.txt"]!);
    const first = await restorePinned(MANIFEST, ["words"], folder, store);
    expect(first.restored).toEqual(["b.txt"]);
    expect(first.files).toEqual(FILES.slice(0, 2).map((f) => ({ file: f.name, sha256: f.sha256, bytes: f.bytes })));
    // The folder has the files with their own names, and no download folder.
    expect(readdirSync(folder).sort()).toEqual(["a.txt", "b.txt"]);
    expect((await restorePinned(MANIFEST, ["words"], folder, store)).restored).toEqual([]);
    expect(store.calls).toEqual(["download 1"]);
  });

  it("replaces a changed file, and refuses a changed or missing asset without a write to the folder", async () => {
    writeFileSync(join(folder, "a.txt"), "changed\n");
    expect((await restorePinned(MANIFEST, ["words"], folder, full())).restored).toContain("a.txt");
    expect(readFileSync(join(folder, "a.txt"), "utf8")).toBe(TEXTS["a.txt"]);
    const bad = full();
    bad.held.set(pinnedAsset(FILES[2]!), bytesOf("other\n"));
    await expect(restorePinned(MANIFEST, ["fonts"], folder, bad)).rejects.toThrow(/c\.ttf: its SHA-256 is/);
    await expect(restorePinned(MANIFEST, ["fonts"], folder, memoryStore())).rejects.toThrow(/c\.ttf: it cannot be read/);
    expect(readdirSync(folder).sort()).toEqual(["a.txt", "b.txt"]);
  });
});

describe("refreshPinned", () => {
  it("uploads only the missing files, and reads no mirror of a file that the store has", async () => {
    const store = memoryStore(new Map([[pinnedAsset(FILES[0]!), bytesOf(TEXTS["a.txt"]!)]]));
    const web = mirror();
    const result = await refreshPinned(MANIFEST, folder, store, { fetch: web.fetch });
    expect(result).toEqual({ uploaded: [pinnedAsset(FILES[1]!), pinnedAsset(FILES[2]!)], checked: 2, faults: [] });
    expect(web.urls).toEqual(["https://example.org/b.txt", "https://example.org/c.ttf"]);
    // The next refresh has no work, and a restore gets the files that the refresh uploaded.
    expect(await refreshPinned(MANIFEST, folder, store, { fetch: web.fetch })).toEqual({ uploaded: [], checked: 0, faults: [] });
    expect((await restorePinned(MANIFEST, ["fonts"], join(folder, "restore"), store)).restored).toEqual(["c.ttf"]);
  });

  it("names each mirror that differs, uploads nothing from it, and goes on with the other files", async () => {
    const store = memoryStore();
    const web = mirror({ "a.txt": new Response("new version\n"), "b.txt": new Response("", { status: 404 }), "c.ttf": new Error("the network is down") });
    const { uploaded, checked, faults } = await refreshPinned(MANIFEST, folder, store, { fetch: web.fetch });
    expect({ uploaded, checked }).toEqual({ uploaded: [], checked: 0 });
    expect(faults.map((f) => f.name)).toEqual(["a.txt", "b.txt", "c.ttf"]);
    expect(faults.map((f) => f.fault).join("\n")).toMatch(/not the pinned [\s\S]*HTTP status 404[\s\S]*the network is down/);
    expect(store.calls).toEqual([]);
  });

  it("checks the mirror of each file with the option all, and refuses a wrong size in the manifest", async () => {
    const store = full();
    expect(await refreshPinned(MANIFEST, folder, store, { all: true, fetch: mirror().fetch })).toEqual({ uploaded: [], checked: 3, faults: [] });
    const wrong = { ...MANIFEST, files: [{ ...FILES[0]!, bytes: 99 }] };
    expect((await refreshPinned(wrong, folder, memoryStore(), { fetch: mirror().fetch })).faults[0]?.fault).toBe("the manifest gives 99 bytes for a.txt, and the file has 7");
  });

  it("stops a mirror that does not answer", async () => {
    const slow = (_url: string, init: { readonly signal: AbortSignal }): Promise<Response> =>
      new Promise((_, reject) => {
        init.signal.addEventListener("abort", () => reject(init.signal.reason as Error));
      });
    const { faults } = await refreshPinned({ ...MANIFEST, files: [FILES[0]!] }, folder, memoryStore(), { fetch: slow, timeoutMs: 5 });
    expect(faults[0]?.fault).toMatch(/timeout/i);
  });
});

describe("ghReleaseStore", () => {
  const gh = (tags: string) => {
    const calls: (readonly string[])[] = [];
    const start = async (args: readonly string[]): Promise<string> => {
      calls.push(args);
      return args[1] === "list" ? tags : args[1] === "view" ? "x-a.txt\ny-b.txt\n" : "";
    };
    return { calls, store: ghReleaseStore({ repository: "owner/name", store: "pinned-files", gh: start }) };
  };

  it("lists, downloads and uploads the assets of the release with argument lists", async () => {
    const { calls, store } = gh("v1\npinned-files\n");
    expect([...(await store.assets())]).toEqual(["x-a.txt", "y-b.txt"]);
    await store.download(["x-a.txt", "y-b.txt"], "/dir");
    await store.upload("/dir/z");
    expect(calls.slice(2)).toEqual([
      ["release", "download", "pinned-files", "--repo", "owner/name", "--dir", "/dir", "--pattern", "x-a.txt", "--pattern", "y-b.txt"],
      ["release", "upload", "pinned-files", "/dir/z", "--repo", "owner/name"],
    ]);
  });

  it("makes the release as a prerelease that is not the latest", async () => {
    const { calls, store } = gh("v1\n");
    expect((await store.assets()).size).toBe(0);
    expect(calls[1]?.slice(0, 3)).toEqual(["release", "create", "pinned-files"]);
    expect(calls[1]).toEqual(expect.arrayContaining(["--prerelease", "--latest=false"]));
  });
});

describe("pinnedCli", () => {
  const start = async (argv: readonly string[], io: Partial<PinnedCliIo> = {}) => {
    const out: string[] = [];
    const err: string[] = [];
    const summary: string[] = [];
    const code = await pinnedCli(argv, {
      readFile: () => JSON.stringify(MANIFEST),
      appendFile: (_path, text) => summary.push(text),
      stdout: (text) => out.push(text),
      stderr: (text) => err.push(text),
      env: { GITHUB_STEP_SUMMARY: "summary" },
      ...io,
    });
    return { code, out: out.join(""), err: err.join(""), summary: summary.join("") };
  };

  it("restores the groups of the arguments", async () => {
    const done = await start(["restore", "--group", "words,fonts", "--folder", folder], { storeOf: full });
    expect(done).toMatchObject({ code: 0, err: "", out: `rigor-pinned: 3 files of words, fonts are in ${folder}, 3 of them from the store pinned-files.\n` });
    expect(await start(["restore", "--group", "words", "--folder", join(folder, "x")], { storeOf: () => memoryStore() })).toMatchObject({ code: 1, err: expect.stringMatching(/cannot be read/) as string });
  });

  it("fails the refresh with one annotation and one table row for each bad mirror", async () => {
    const web = mirror({ "b.txt": new Error("50% | gone\nnow") });
    const done = await start(["refresh", "--all", "--folder", folder], { storeOf: full, fetch: web.fetch });
    expect(done.code).toBe(1);
    expect(done.out).toContain("::error title=The mirror of b.txt differs from the manifest::https://example.org/b.txt: 50%25 | gone%0Anow\n");
    expect(done.summary).toContain(String.raw`| b\.txt | https\:\/\/example\.org\/b\.txt | 50\% \| gone now |`);
    expect(await start(["refresh", "--folder", folder], { storeOf: full, fetch: mirror().fetch })).toMatchObject({ code: 0, summary: "" });
  });

  it("gives the help, and the code 2 for a bad argument or a bad manifest", async () => {
    expect(await start(["--help"])).toMatchObject({ code: 0, out: PINNED_HELP });
    for (const argv of [[], ["remove", "--folder", "x"], ["restore", "--folder", "x"], ["refresh"], ["refresh", "--folder", "x", "--other"]]) expect((await start(argv)).code, argv.join(" ")).toBe(2);
    expect(await start(["refresh", "--folder", "x"], { readFile: () => "{}" })).toMatchObject({ code: 2, err: expect.stringMatching(/the schema/) as string });
  });
});
