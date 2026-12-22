/**
 * The pinned input files of a gate, for Node only. A manifest lists each file with its mirror, its SHA-256, its size and its
 * group. The store holds one asset for each file, for example the assets of a GitHub release. A gate restores its files from
 * the store, and it does not read a mirror. Thus a mirror that is down or changes does not stop a gate.
 *
 * - `restorePinned` gets the files of a group into a folder and checks each hash with `checkFixtures`.
 * - `refreshPinned` fetches each file that the store does not have from its mirror, checks it and uploads it. It can also
 *   check that each mirror still gives the bytes of the manifest.
 */
import { execFile } from "node:child_process";
import { mkdir, mkdtemp, rename, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { promisify } from "node:util";
import { errorMessage } from "@mark1russell7/text";
import { type FixtureHash, checkFixtures } from "./fixtures.ts";

export { type FixtureHash } from "./fixtures.ts";

/** The value of the field `schema` of a manifest. */
export const PINNED_SCHEMA = "pinned/1";

/** One pinned file of a manifest. */
export interface PinnedFile {
  /** The name of the file in a folder: letters, digits, `.`, `-` and `_`. */
  readonly name: string;
  /** The mirror of the file, an https address. Only `refreshPinned` reads it. */
  readonly url: string;
  /** The SHA-256 of the bytes of the file, as 64 lowercase hex characters. */
  readonly sha256: string;
  /** The size of the file in bytes. */
  readonly bytes: number;
  /** The group of the file. A gate restores one or more groups. */
  readonly group: string;
}

/** The manifest of the pinned files of a repository. */
export interface PinnedManifest {
  readonly schema: typeof PINNED_SCHEMA;
  /** The repository of the store, as `owner/name`. */
  readonly repository: string;
  /** The tag of the release that holds the assets. */
  readonly store: string;
  readonly files: readonly PinnedFile[];
}

/** The store of the pinned files. `ghReleaseStore` gives the store of a GitHub release, and a test gives its own. */
export interface PinnedStore {
  /** This function gives the names of the assets. It makes the store when the store is not there. */
  readonly assets: () => Promise<ReadonlySet<string>>;
  /** This function gets the assets into a folder, each with the name of the asset. */
  readonly download: (assets: readonly string[], folder: string) => Promise<void>;
  /** This function uploads the file at `path`. The name of the file is the name of the asset. */
  readonly upload: (path: string) => Promise<void>;
}

const SHA256 = /^[0-9a-f]{64}$/u;

/** This function reads the text of a manifest and examines it. An error names the file and the field that is not correct. */
export function readPinnedManifest(text: string): PinnedManifest {
  const manifest = JSON.parse(text) as Partial<PinnedManifest> | null;
  if (manifest?.schema !== PINNED_SCHEMA) throw new RangeError(`readPinnedManifest: the schema is ${JSON.stringify(PINNED_SCHEMA)}, not ${JSON.stringify(manifest?.schema)}.`);
  if (!/^[\w.-]+\/[\w.-]+$/u.test(String(manifest.repository))) throw new RangeError(`readPinnedManifest: the repository is "owner/name", not ${JSON.stringify(manifest.repository)}.`);
  if (!/^[\w.-]+$/u.test(String(manifest.store)) || String(manifest.store).startsWith("-")) throw new RangeError(`readPinnedManifest: the store is the tag of a release, not ${JSON.stringify(manifest.store)}.`);
  if (!Array.isArray(manifest.files)) throw new RangeError("readPinnedManifest: the files are a list.");
  const seen = new Set<string>();
  for (const file of manifest.files as readonly Partial<PinnedFile>[]) {
    const name = String(file.name);
    // A name goes into a path and into an argument list, so it has no separator and no first "-" or ".".
    if (!/^[\w][\w.-]*$/u.test(name)) throw new RangeError(`readPinnedManifest: the name ${JSON.stringify(file.name)} is not a plain file name.`);
    if (seen.has(name)) throw new RangeError(`readPinnedManifest: the name ${JSON.stringify(name)} is in the manifest 2 times.`);
    seen.add(name);
    if (!SHA256.test(String(file.sha256))) throw new RangeError(`readPinnedManifest: the SHA-256 of ${JSON.stringify(name)} is 64 lowercase hex characters, not ${JSON.stringify(file.sha256)}.`);
    if (!(Number.isSafeInteger(file.bytes) && file.bytes! > 0)) throw new RangeError(`readPinnedManifest: the size of ${JSON.stringify(name)} is a whole number of 1 or more, not ${file.bytes}.`);
    if (!/^https:\/\/\S+$/u.test(String(file.url))) throw new RangeError(`readPinnedManifest: the mirror of ${JSON.stringify(name)} is an https address, not ${JSON.stringify(file.url)}.`);
    if (!/^[\w-]+$/u.test(String(file.group))) throw new RangeError(`readPinnedManifest: the group of ${JSON.stringify(name)} is one word, not ${JSON.stringify(file.group)}.`);
  }
  return manifest as PinnedManifest;
}

/** This function gives the name of the asset of a file. The start of the hash is in the name, so new bytes give a new asset. */
export function pinnedAsset(file: Pick<PinnedFile, "name" | "sha256">): string {
  return `${file.sha256.slice(0, 16)}-${file.name}`;
}

/** This function gives the files of the groups, in the order of the manifest. It refuses a group with no file. */
export function pinnedGroups(manifest: PinnedManifest, groups: readonly string[]): PinnedFile[] {
  for (const group of groups) {
    if (!manifest.files.some((file) => file.group === group)) throw new RangeError(`pinnedGroups: the manifest has no file in the group ${JSON.stringify(group)}.`);
  }
  return manifest.files.filter((file) => groups.includes(file.group));
}

/** This function checks the hash and the size of a file with the reader of `checkFixtures`. */
function checkPinned(folder: string, file: PinnedFile, read?: () => Uint8Array): FixtureHash {
  const [hash] = checkFixtures(folder, [{ file: file.name, sha256: file.sha256 }], read === undefined ? {} : { read });
  if (hash!.bytes !== file.bytes) throw new Error(`the manifest gives ${file.bytes} bytes for ${file.name}, and the file has ${hash!.bytes}`);
  return hash!;
}

/** The result of `restorePinned`. */
export interface PinnedRestore {
  /** The path, the hash and the size of each file of the groups. The record of a run keeps them, and `fixtureDifferences` compares them. */
  readonly files: readonly FixtureHash[];
  /** The names of the files that came from the store. Each other file was in the folder with the correct bytes. */
  readonly restored: readonly string[];
}

/**
 * This function restores the files of the groups from the store into a folder. A file with the correct bytes stays.
 * It then checks each file, so a missing or changed asset is an error. It does not read a mirror.
 */
export async function restorePinned(manifest: PinnedManifest, groups: readonly string[], folder: string, store: PinnedStore): Promise<PinnedRestore> {
  const files = pinnedGroups(manifest, groups);
  await mkdir(folder, { recursive: true });
  const missing = files.filter((file) => !holds(folder, file));
  if (missing.length > 0) {
    const download = await mkdtemp(join(folder, ".pinned-"));
    try {
      await store.download(missing.map(pinnedAsset), download);
      // The rename comes after the check, so the folder does not get a bad file.
      for (const file of missing) {
        checkFixtures(download, [{ file: pinnedAsset(file), sha256: file.sha256 }]);
        await rename(join(download, pinnedAsset(file)), join(folder, file.name));
      }
    } finally {
      await rm(download, { recursive: true, force: true });
    }
  }
  return { files: files.map((file) => checkPinned(folder, file)), restored: missing.map((file) => file.name) };
}

/** This function tells if a folder has the correct bytes of a file. */
function holds(folder: string, file: PinnedFile): boolean {
  try {
    checkPinned(folder, file);
    return true;
  } catch {
    return false;
  }
}

/** A file whose mirror does not give the bytes of the manifest. */
export interface MirrorFault {
  readonly name: string;
  readonly url: string;
  readonly fault: string;
}

/** The options of `refreshPinned`. */
export interface PinnedRefreshOptions {
  /** With `true`, the function also checks the mirror of each file that the store has. The default is `false`. */
  readonly all?: boolean;
  /** The fetch of a mirror. The default is the global `fetch`. */
  readonly fetch?: (url: string, init: { readonly signal: AbortSignal }) => Promise<Response>;
  /** The most time of one fetch in milliseconds. The default is 60 000. */
  readonly timeoutMs?: number;
}

/** The result of `refreshPinned`. */
export interface PinnedRefresh {
  /** The names of the assets that the function uploaded. */
  readonly uploaded: readonly string[];
  /** The count of the mirrors that gave the bytes of the manifest. */
  readonly checked: number;
  /** The mirrors that did not. A job fails on a list with a fault. */
  readonly faults: readonly MirrorFault[];
}

/**
 * This function puts each missing file of the manifest into the store. It fetches the file from its mirror, one file at a time,
 * and uploads only bytes with the hash of the manifest. A bad mirror does not stop the other files: the result has its fault.
 */
export async function refreshPinned(manifest: PinnedManifest, folder: string, store: PinnedStore, options: PinnedRefreshOptions = {}): Promise<PinnedRefresh> {
  const get = options.fetch ?? fetch;
  const timeoutMs = options.timeoutMs ?? 60_000;
  const assets = await store.assets();
  await mkdir(folder, { recursive: true });
  const uploaded: string[] = [];
  const faults: MirrorFault[] = [];
  let checked = 0;
  for (const file of manifest.files) {
    const missing = !assets.has(pinnedAsset(file));
    if (!missing && options.all !== true) continue;
    let bytes: Uint8Array;
    try {
      const response = await get(file.url, { signal: AbortSignal.timeout(timeoutMs) });
      if (!response.ok) throw new Error(`the mirror gave the HTTP status ${response.status}`);
      const body = new Uint8Array(await response.arrayBuffer());
      checkPinned(".", file, () => body);
      bytes = body;
    } catch (error) {
      faults.push({ name: file.name, url: file.url, fault: errorMessage(error) });
      continue;
    }
    checked += 1;
    if (!missing) continue;
    const path = join(folder, pinnedAsset(file));
    await writeFile(path, bytes);
    await store.upload(path);
    uploaded.push(pinnedAsset(file));
  }
  return { uploaded, checked, faults };
}

/** The place of a release store. */
export interface ReleaseStoreOptions {
  /** The repository as `owner/name`. */
  readonly repository: string;
  /** The tag of the release. */
  readonly store: string;
  /** The start of the command `gh` with an argument list and no shell. It gives the standard output. The default starts `gh`. */
  readonly gh?: (args: readonly string[]) => Promise<string>;
}

/** This function starts `gh` with an argument list and no shell. */
async function startGh(args: readonly string[]): Promise<string> {
  return (await promisify(execFile)("gh", [...args], { maxBuffer: 16 * 1024 * 1024, windowsHide: true })).stdout;
}

/**
 * This function gives the store of a GitHub release, through the command `gh`. The release is a prerelease that is not the latest,
 * so it does not show as a version of the repository. The command reads the token of its environment.
 */
export function ghReleaseStore(options: ReleaseStoreOptions): PinnedStore {
  const { repository, store } = options;
  const gh = options.gh ?? startGh;
  const at = ["--repo", repository];
  const lines = (text: string): string[] => text.split("\n").map((line) => line.trim()).filter((line) => line !== "");
  return {
    assets: async () => {
      const tags = lines(await gh(["release", "list", ...at, "--json", "tagName", "--jq", ".[].tagName", "--limit", "1000"]));
      if (!tags.includes(store)) {
        const notes = "The pinned input files of the gates. The name of each asset starts with its SHA-256. Do not delete or change an asset.";
        await gh(["release", "create", store, ...at, "--title", "Pinned files of the gates", "--notes", notes, "--prerelease", "--latest=false"]);
        return new Set();
      }
      return new Set(lines(await gh(["release", "view", store, ...at, "--json", "assets", "--jq", ".assets[].name"])));
    },
    download: async (assets, folder) => {
      await gh(["release", "download", store, ...at, "--dir", folder, ...assets.flatMap((asset) => ["--pattern", asset])]);
    },
    upload: async (path) => {
      await gh(["release", "upload", store, path, ...at]);
    },
  };
}
