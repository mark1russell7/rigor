// The work of the bin `rigor-rigs`. The bin gives the reads of GitHub, so a test can give fake reads.
import { checkRigSource, readRigSources, type CellChange, type RigMap, type RigSource } from "./rigs.ts";

/** The input and output of `runRigs`. */
export interface RigsIo {
  /** This function gives the text of a file of a repository on its default branch, or on `ref`. */
  readonly read: (source: RigSource, ref?: string) => Promise<string>;
  /** This function gives the text of a local file. */
  readonly readLocal: (path: string) => Promise<string>;
  readonly stdout: (text: string) => void;
  readonly stderr: (text: string) => void;
  readonly env: Readonly<Record<string, string | undefined>>;
  /** This function adds Markdown to the summary of the job, when the job has one. */
  readonly summary?: (markdown: string) => Promise<void>;
}

export const RIGS_USAGE = `Usage: rigor-rigs check [--file <path>] [--repo <owner/name>] [--map <owner/name:path>] [--ref <branch>]

The command checks the local file of rig records of a repository against the map of the rigs:
  --file  the path of the file in the repository. The default is docs/rigs.json.
  --repo  the repository. The default is the value of GITHUB_REPOSITORY.
  --map   the file of the map. The default is mark1russell7/rigor:docs/rigs.json.
  --ref   the branch of the map. The default is main.
It reads the map and each source from GitHub. It exits with 1 when the file has a problem, or when its change makes a
combination worse, loses a combination or adds a gap.
`;

const DEFAULTS = { file: "docs/rigs.json", map: "mark1russell7/rigor:docs/rigs.json", ref: "main" } as const;

/** This function parses the arguments. It throws an `Error` with the usage for a bad argument. */
function parse(argv: readonly string[], env: RigsIo["env"]): { file: string; repo: string; map: RigSource; ref: string } {
  const [command, ...rest] = argv;
  if (command !== "check") throw new Error(`The command is "check", not ${JSON.stringify(command ?? "")}.\n\n${RIGS_USAGE}`);
  const flags: Record<string, string> = {};
  for (let i = 0; i < rest.length; i += 2) {
    const name = rest[i]!;
    const value = rest[i + 1];
    if (!["--file", "--repo", "--map", "--ref"].includes(name) || value === undefined) throw new Error(`The argument ${name} is not known or has no value.\n\n${RIGS_USAGE}`);
    flags[name.slice(2)] = value;
  }
  const repo = flags["repo"] ?? env["GITHUB_REPOSITORY"];
  if (repo === undefined || !/^[\w.-]+\/[\w.-]+$/.test(repo)) throw new Error(`Give the repository as <owner/name> with --repo or GITHUB_REPOSITORY, not ${JSON.stringify(repo ?? "")}.`);
  const map = flags["map"] ?? DEFAULTS.map;
  const colon = map.indexOf(":");
  if (colon < 1 || colon === map.length - 1) throw new Error(`Give the map as <owner/name:path>, not ${JSON.stringify(map)}.`);
  return { file: flags["file"] ?? DEFAULTS.file, repo, map: { repo: map.slice(0, colon), path: map.slice(colon + 1) }, ref: flags["ref"] ?? DEFAULTS.ref };
}

const message = (error: unknown): string => (error instanceof Error ? error.message : String(error));
const line = (change: CellChange): string => `${change.key}: ${change.from ?? "none"} to ${change.to ?? "none"}`;

/** This function runs the bin `rigor-rigs`, and gives its exit code: 0 when the check holds, 1 when it does not. */
export async function runRigs(argv: readonly string[], io: RigsIo): Promise<number> {
  const { file, repo, map: mapFile, ref } = parse(argv, io.env);
  const map = JSON.parse(await io.read(mapFile, ref)) as RigMap;
  const source = (map.sources ?? []).find((known) => known.repo === repo && known.path === file) ?? { repo, path: file };
  const reads = await readRigSources(map, (known) => io.read(known));
  let text: string;
  try {
    text = await io.readLocal(file);
  } catch (error) {
    io.stderr(`rigor-rigs: the local file ${file} has no read: ${message(error)}\n`);
    return 1;
  }
  const check = checkRigSource(map, reads, { source, text });
  const out: string[] = [];
  const where = `${repo}/${file}`;
  if (check.problems.length > 0) out.push(`The file ${where} has ${check.problems.length} problems:`, ...check.problems.map((problem) => `- ${problem}`));
  const change = check.change;
  if (change !== undefined) {
    const gaps = change.added.filter((added) => added.to === "gap");
    const sections: [string, readonly CellChange[]][] = [
      ["Worse", change.worse],
      ["Lost", change.removed],
      ["New gaps", gaps],
      ["Better", change.better],
    ];
    out.push(check.holds ? `The change of ${where} holds the coverage of the rigs.` : `The change of ${where} does not hold the coverage of the rigs.`);
    for (const [title, list] of sections) if (list.length > 0) out.push(`${title} (${list.length}):`, ...list.map((item) => `- ${line(item)}`));
    if (change.better.length > 0) out.push(`Update docs/rig-baseline.json of ${mapFile.repo} to keep the gain.`);
  }
  const report = `${out.join("\n")}\n`;
  if (check.holds) io.stdout(report);
  else io.stderr(report);
  await io.summary?.(`### The rig records of ${where}\n\n${out.join("\n")}\n`);
  return check.holds ? 0 : 1;
}
