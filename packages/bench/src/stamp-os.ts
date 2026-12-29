/**
 * This internal file reads the stamps of one tree on one operating system. A CI job runs it on Linux and on Windows, and a third job
 * compares the two reads with `stamp-os-compare.ts`.
 */
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { type CodeStampOptions, codeStamp } from "./code-stamp.ts";
import type { StampOsRead, StampOsRow } from "./stamp-os-compare.ts";

const LOCK = `lockfileVersion: '9.0'

importers:

  .:
    dependencies:
      engine:
        specifier: ^1.0.0
        version: 1.0.0

packages:

  engine@1.0.0:
    resolution: {integrity: sha512-INTEGRITY}

snapshots:

  engine@1.0.0: {}
`;

/** This function gives the small tree of a read. The file `lib/old.cjs` is CommonJS, so the bundle holds its path. */
function treeFiles(code: string, data: string, integrity: string): Record<string, string> {
  return {
    "sub/entry.ts": 'import old from "../lib/old.cjs";\nexport const value = old.v;\n',
    "lib/old.cjs": `module.exports = { v: ${code} };\n`,
    "pnpm-lock.yaml": LOCK.replace("INTEGRITY", () => integrity),
    "data/deep/table.json": `[1,\n${data}]\n`,
  };
}

/** This function gives the stamp of one small tree. On Windows each file has CRLF line ends, as a checkout with no `eol` rule has. */
async function treeStamp(files: Record<string, string>, platform: string): Promise<StampOsRow> {
  const root = mkdtempSync(join(tmpdir(), "stamp-os-"));
  try {
    for (const [path, text] of Object.entries(files)) {
      mkdirSync(dirname(join(root, path)), { recursive: true });
      writeFileSync(join(root, path), platform === "win32" ? text.replaceAll("\n", "\r\n") : text);
    }
    const options: CodeStampOptions = {
      cwd: root,
      entries: ["sub/entry.ts"],
      dataFiles: ["data/deep/table.json"],
      engines: { names: ["engine"], lockFile: "pnpm-lock.yaml", importer: "." },
      node: "any",
    };
    const stamp = await codeStamp(options);
    return { hash: stamp.hash, parts: { ...stamp.parts }, inputs: stamp.inputs };
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

/**
 * This function reads the stamps of this operating system: the checkout of the repository, a small tree, and the flips of the small tree.
 * The option `node` is a constant, because a compare of 2 reads is not a read of the Node major.
 */
export async function readStampOs(repository: string, platform: string = process.platform): Promise<StampOsRead> {
  const real = await codeStamp({
    cwd: repository,
    entries: ["packages/bench/src/paired.ts"],
    dataFiles: ["packages/bench/src/model.fixture.json"],
    engines: { names: ["esbuild"], lockFile: "pnpm-lock.yaml", importer: "packages/bench" },
    node: "any",
  });
  return {
    platform,
    rows: {
      checkout: { hash: real.hash, parts: { ...real.parts }, inputs: real.inputs },
      tree: await treeStamp(treeFiles("1", "2", "a"), platform),
      "flip-code": await treeStamp(treeFiles("2", "2", "a"), platform),
      "flip-data": await treeStamp(treeFiles("1", "3", "a"), platform),
      "flip-engine": await treeStamp(treeFiles("1", "2", "b"), platform),
    },
  };
}
