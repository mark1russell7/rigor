// The replay of the test selection on merged pull requests: how many broken test files does a tool miss, and how much test time
// does it save? For each pull request, the script puts the sources back to their old text and keeps the new tests. The test files
// that fail then and pass with the new source are the truth. A tool that does not select one of them has a miss.
//
//   node scripts/selection-replay.ts --repo ../collections --pulls 10 --selector ../template/.github/actions/bundles/select.mjs --out replay.json
//
// The two tools are `vitest related` (the import graph of Vite) and the selector of the template (a read of the import paths and
// the path strings). The workflow selection-replay.yml starts the script: the full test runs go to CI, not to a shared computer.
// The script checks out commits in the repository of `--repo`, so give it a clone of its own.

import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, relative, resolve } from "node:path";
import { benchOptions } from "../packages/bench/src/bench-options.ts";
import { type FileRun, type ReplayRow, brokenFiles, changeKind, summarize, toolRow } from "./selection-change.ts";

const read = benchOptions(process.argv.slice(2), {
  command: "node scripts/selection-replay.ts",
  options: {
    repo: { type: "text", required: true, placeholder: "folder", text: "The clone of the repository. The script checks out commits in it." },
    pulls: { type: "integer", default: 10, min: 1, text: "The count of the pull requests." },
    selector: { type: "text", required: true, placeholder: "file", text: "The selector of the template." },
    workers: { type: "text", default: "4", text: "The workers of Vitest, a count or a percentage." },
    from: { type: "text", default: "origin/main", placeholder: "commit", text: "The commit of the newest pull request." },
    out: { type: "text", default: "selection-replay.json", placeholder: "file", text: "The file of the rows." },
  },
});
if (read.tag === "err") throw read.error;
const { pulls, workers, from, out } = read.value.values;
const repo = realpathSync(resolve(read.value.values.repo));
const selector = resolve(read.value.values.selector);
const temp = mkdtempSync(join(tmpdir(), "selection-replay-"));

const git = (...args: string[]): string => execFileSync("git", ["-c", "user.name=replay", "-c", "user.email=replay@localhost", ...args], { cwd: repo, encoding: "utf8", maxBuffer: 1 << 28 }).trimEnd();
const lines = (text: string): string[] => text.split("\n").filter((l) => l !== "");

/** The folders with a config of Vitest. The run of a folder is the run of its package. */
function suites(): string[] {
  const packages = existsSync(join(repo, "packages")) ? readdirSync(join(repo, "packages")).map((name) => join(repo, "packages", name)) : [];
  return [repo, ...packages].filter((folder) => existsSync(join(folder, "vitest.config.ts")) && existsSync(join(folder, "package.json")));
}

/** The Vitest program of a package. */
const vitest = (folder: string): string => join(existsSync(join(folder, "node_modules/vitest")) ? folder : repo, "node_modules/vitest/vitest.mjs");

interface Report {
  readonly testResults: readonly { readonly name: string; readonly status: string; readonly startTime: number; readonly endTime: number }[];
}

/** One full run of each package, with one record for each test file. A package with no report is an error. */
function fullRun(): FileRun[] {
  return suites().flatMap((folder) => {
    const file = join(temp, "report.json");
    rmSync(file, { force: true });
    const child = spawnSync(process.execPath, [vitest(folder), "run", "--reporter=json", `--outputFile=${file}`, `--maxWorkers=${workers}`, "--passWithNoTests"], { cwd: folder, encoding: "utf8", timeout: 20 * 60_000, maxBuffer: 1 << 28 });
    if (!existsSync(file)) throw new Error(`No report of ${relative(repo, folder)}: ${child.stderr.slice(-2000)}`);
    const report = JSON.parse(readFileSync(file, "utf8")) as Report;
    return report.testResults.map((r) => ({ file: relative(repo, realpathSync(r.name)), failed: r.status !== "passed", ms: Math.max(0, r.endTime - r.startTime) }));
  });
}

/** The test files that the import graph of Vite reaches from the changed files. */
function related(base: string): string[] {
  return suites().flatMap((folder) => {
    const text = execFileSync(process.execPath, [vitest(folder), "list", "--filesOnly", "--json", "--changed", base, "--passWithNoTests"], { cwd: folder, encoding: "utf8", maxBuffer: 1 << 28 });
    const list = JSON.parse(text.slice(text.indexOf("["))) as { readonly file: string }[];
    return [...new Set(list.map((f) => relative(repo, realpathSync(f.file))))];
  });
}

/** The test files of the selector of the template, or null when it selects each test. */
function selected(base: string, head: string): string[] | null {
  const cut = join(temp, "cut.txt");
  rmSync(cut, { force: true });
  const env = { ...process.env, BASE_SHA: base, HEAD_SHA: head, ROOT: ".", GLOBAL: "", SELECTOR_REF: "", OUT: join(temp, "selection.json"), TESTS: "**/*.test.ts", INERT: "**/*.md\ndocs/**", ROUTES: "", CUT_OUT: cut, GITHUB_OUTPUT: join(temp, "output.txt") };
  execFileSync(process.execPath, [selector], { cwd: repo, env, encoding: "utf8", maxBuffer: 1 << 28 });
  return existsSync(cut) ? lines(readFileSync(cut, "utf8")) : null;
}

const rows: ReplayRow[] = [];
const skipped: { readonly commit: string; readonly reason: string }[] = [];
const save = (): void => writeFileSync(out, `${JSON.stringify({ repo: git("remote", "get-url", "origin"), from: git("rev-parse", from), node: process.version, rows, skipped, summary: summarize(rows) }, null, 2)}\n`);

for (const line of lines(git("log", "--first-parent", "--format=%H %s", from))) {
  if (rows.length >= pulls) break;
  const [commit = "", ...words] = line.split(" ");
  const title = words.join(" ");
  if (!/\(#\d+\)$|^Merge pull request #\d+/.test(title)) continue;
  const parent = `${commit}^1`;
  const sources = lines(git("diff", "--name-only", "--no-renames", parent, commit)).filter((f) => changeKind(f) === "source");
  if (sources.length === 0) continue;
  try {
    git("checkout", "-q", "-f", "--detach", commit);
    execFileSync("pnpm", ["install", "--frozen-lockfile", "--prefer-offline"], { cwd: repo, stdio: "ignore" });
    // The base of the replay is the pull request with its old sources. The head is the pull request on that base.
    const old = lines(git("ls-tree", "-r", "--name-only", parent, "--", ...sources));
    const gone = sources.filter((f) => !old.includes(f) && existsSync(join(repo, f)));
    if (old.length > 0) git("checkout", "-q", parent, "--", ...old);
    if (gone.length > 0) git("rm", "-q", "-f", "--", ...gone);
    git("commit", "-q", "--no-verify", "--allow-empty", "-m", "the old sources");
    const base = git("rev-parse", "HEAD");
    const before = fullRun();
    const head = git("commit-tree", `${commit}^{tree}`, "-p", base, "-m", "the new sources");
    git("checkout", "-q", "-f", "--detach", head);
    const after = fullRun();
    const broken = brokenFiles(after, before);
    const tools = { "vitest related": toolRow(related(base), after, broken), selector: toolRow(selected(base, head), after, broken) };
    rows.push({ commit, title, sources: sources.length, tests: after.length, testMs: after.reduce((sum, f) => sum + f.ms, 0), broken, tools });
    console.log(`${commit.slice(0, 7)} ${broken.length} broken of ${after.length}: ${Object.entries(tools).map(([id, t]) => `${id} ${t.selected} selected, ${t.missed.length} missed`).join("; ")}`);
  } catch (error) {
    skipped.push({ commit, reason: String(error).slice(0, 500) });
    console.log(`${commit.slice(0, 7)} skipped: ${String(error).split("\n")[0]}`);
  }
  save();
}
save();
console.log(JSON.stringify(summarize(rows), null, 2));
rmSync(temp, { recursive: true, force: true });
if (rows.length === 0) throw new Error("The replay has no pull request.");
