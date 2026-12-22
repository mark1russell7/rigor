/**
 * The command line of `rigor-pinned`: the restore of the pinned files of a gate, and the refresh of their store. The work is in
 * this file, so a test can start the same command.
 */
import { parseArgs } from "node:util";
import { errorMessage, escapeMarkdown, escapeWorkflowData, escapeWorkflowProperty } from "@mark1russell7/text";
import { type PinnedManifest, type PinnedRefreshOptions, type PinnedStore, ghReleaseStore, readPinnedManifest, refreshPinned, restorePinned } from "./pinned.ts";

/** The help text of `rigor-pinned`. */
export const PINNED_HELP: string = `rigor-pinned: the pinned input files of the gates of a repository.

  rigor-pinned restore --group <a,b> --folder <dir> [--manifest pinned.json]
  rigor-pinned refresh --folder <dir> [--all] [--manifest pinned.json]

  restore   gets the files of the groups from the release of the manifest into the folder, and checks each SHA-256.
            It does not read a mirror.
  refresh   fetches each file that the release does not have from its mirror, checks it and uploads it.
  --all     also checks that the mirror of each other file gives the bytes of the manifest.

  The command "gh" and its token give the access to the release. The exit code is 0 for a success, 1 for a file or a mirror
  that is not correct, and 2 for a bad argument or a bad manifest.
`;

/** The inputs and outputs of `pinnedCli`. The bin gives the files, the streams and the environment of the process. */
export interface PinnedCliIo {
  readonly readFile: (path: string) => string;
  readonly appendFile: (path: string, text: string) => void;
  readonly stdout: (text: string) => void;
  readonly stderr: (text: string) => void;
  /** The environment. The command reads `GITHUB_STEP_SUMMARY` from it. */
  readonly env: Readonly<Record<string, string | undefined>>;
  /** The store of a manifest. The default is `ghReleaseStore`. */
  readonly storeOf?: (manifest: PinnedManifest) => PinnedStore;
  /** The fetch of a mirror. The default is the global `fetch`. */
  readonly fetch?: PinnedRefreshOptions["fetch"];
}

/** The checked arguments of one start. */
type Job = { readonly kind: "restore"; readonly groups: readonly string[]; readonly folder: string } | { readonly kind: "refresh"; readonly all: boolean; readonly folder: string };

/** This function reads the arguments after the options. */
function jobOf(kind: string | undefined, values: { group?: string | undefined; folder?: string | undefined; all?: boolean | undefined }): Job {
  const { folder } = values;
  if (kind !== "restore" && kind !== "refresh") throw new Error(`the command is restore or refresh, not ${JSON.stringify(kind)}`);
  if (folder === undefined || folder === "") throw new Error(`${kind} needs --folder <dir>`);
  if (kind === "refresh") return { kind, folder, all: values.all === true };
  const groups = (values.group ?? "").split(",").filter((group) => group !== "");
  if (groups.length === 0) throw new Error("restore needs --group <a,b>");
  return { kind, folder, groups };
}

/**
 * This function is the command `rigor-pinned`. A mirror that differs from the manifest gives one error annotation for each file.
 * It also gives one table in the step summary, so the weekly check of the mirrors is easy to read.
 *
 * @param argv - The arguments after the name of the command.
 * @param io - The files, the streams and the environment.
 * @returns The exit code.
 */
export async function pinnedCli(argv: readonly string[], io: PinnedCliIo): Promise<number> {
  let job: Job;
  let manifest: PinnedManifest;
  try {
    const { positionals, values } = parseArgs({
      args: [...argv],
      allowPositionals: true,
      options: { group: { type: "string" }, folder: { type: "string" }, manifest: { type: "string", default: "pinned.json" }, all: { type: "boolean" }, help: { type: "boolean", short: "h" } },
    });
    if (values.help === true) {
      io.stdout(PINNED_HELP);
      return 0;
    }
    job = jobOf(positionals[0], values);
    manifest = readPinnedManifest(io.readFile(values.manifest));
  } catch (error) {
    io.stderr(`rigor-pinned: ${errorMessage(error)}\n`);
    return 2;
  }
  const store = (io.storeOf ?? ghReleaseStore)(manifest);
  try {
    if (job.kind === "restore") {
      const { files, restored } = await restorePinned(manifest, job.groups, job.folder, store);
      io.stdout(`rigor-pinned: ${files.length} files of ${job.groups.join(", ")} are in ${job.folder}, ${restored.length} of them from the store ${manifest.store}.\n`);
      return 0;
    }
    const { uploaded, checked, faults } = await refreshPinned(manifest, job.folder, store, { all: job.all, ...(io.fetch === undefined ? {} : { fetch: io.fetch }) });
    io.stdout(`rigor-pinned: ${checked} mirrors gave the bytes of the manifest, and ${uploaded.length} files went into the store ${manifest.store}.\n`);
    if (faults.length === 0) return 0;
    for (const { name, url, fault } of faults) io.stdout(`::error title=${escapeWorkflowProperty(`The mirror of ${name} differs from the manifest`)}::${escapeWorkflowData(`${url}: ${fault}`)}\n`);
    const summary = io.env["GITHUB_STEP_SUMMARY"];
    if (summary !== undefined && summary !== "") {
      const rows = faults.map(({ name, url, fault }) => `| ${[name, url, fault].map((text) => escapeMarkdown(text.replaceAll(/\s+/gu, " "))).join(" | ")} |`);
      io.appendFile(summary, ["## The mirrors that differ from the manifest", "", "| File | Mirror | Fault |", "| --- | --- | --- |", ...rows, "", ""].join("\n"));
    }
    return 1;
  } catch (error) {
    io.stderr(`rigor-pinned: ${errorMessage(error)}\n`);
    return 1;
  }
}
