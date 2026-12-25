import { spawnSync } from "node:child_process";
import { appendFileSync, cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, relative, sep } from "node:path";

/**
 * The fixture repositories of the tests of code that reads git, with few git starts. Each start of a process costs time.
 * On Windows it also costs kernel memory, so a suite that starts thousands of git processes can stop the computer.
 *
 * - A test file makes one empty repository with one `git init`. Each other repository copies its `.git` folder, with no git start.
 * - `stageAll` puts each file in the index with one git start. This is enough for code that reads only `git ls-files`.
 * - `commitAll` commits each file with two git starts, for code that reads the history.
 * - `copy` copies a repository with its work tree and no git start, for a case that changes a shared repository.
 * - `importCommits` makes many commits with one git start, as a push of another clone does.
 * - `remoteOf` makes a bare remote of a repository with no git start.
 * - `shared` builds each fixture repository one time, and gives each case its own copy.
 */

/**
 * The identity of the commits of the tests, with no signature, no hooks and no automatic maintenance. After a commit, git
 * can start `git maintenance run --auto` as a detached process. That process can still write in `.git` while `copy`
 * reads the folder, and the copy then fails with ENOENT.
 */
const GIT_OPTIONS: readonly string[] = [
  "-c",
  "user.name=test",
  "-c",
  "user.email=test@example.com",
  "-c",
  "commit.gpgsign=false",
  "-c",
  "core.hooksPath=/dev/null",
  "-c",
  "gc.auto=0",
  "-c",
  "maintenance.auto=false",
];

/**
 * The environment of the git of the fixtures. A git hook sets variables, for example `GIT_DIR`, and with them git writes to
 * the repository of the hook, not to the fixture.
 */
function fixtureEnv(): NodeJS.ProcessEnv {
  const env = { ...process.env };
  for (const name of ["GIT_DIR", "GIT_WORK_TREE", "GIT_INDEX_FILE", "GIT_COMMON_DIR", "GIT_OBJECT_DIRECTORY", "GIT_ALTERNATE_OBJECT_DIRECTORIES", "GIT_PREFIX"]) delete env[name];
  return env;
}

/** One commit of `importCommits`. */
export interface ImportedCommit {
  /** The full name of the ref that gets the commit, for example `refs/heads/main`. Each ref occurs one time in a call. */
  readonly ref: string;
  /** The revision under the commit. With no value, the commit goes on the ref. A new ref then starts with no parent. */
  readonly from?: string;
  /** The message of the commit. The default is `imported`. */
  readonly message?: string;
  /** The text of each path, or `null` for a path that the commit removes. */
  readonly files: Readonly<Record<string, string | null>>;
}

/** The options of `gitFixtures`. */
export interface GitFixtureOptions {
  /**
   * With `true`, the config file of each repository has the identity of the tests, no signature and no maintenance. Give it when the
   * code under test commits, because that git does not get the options of the fixtures. The default is false.
   */
  readonly config?: boolean;
}

/** The fixture repositories of one test file. */
export interface GitFixtures {
  /** The temporary folder of the test file. */
  readonly temp: string;
  /** This function makes a new empty folder in the temporary folder, and gives its path. */
  folder(): string;
  /** This function writes each file in `root`. An object becomes JSON. */
  write(root: string, files: Readonly<Record<string, unknown>>): void;
  /** This function writes each file in a new folder, and gives its path. The folder is not a repository. */
  fixture(files: Readonly<Record<string, unknown>>): string;
  /** This function starts git in `root` with the identity of the tests, and gives its output. It throws when git fails. */
  git(root: string, ...args: string[]): string;
  /** This function makes `root` a repository with the branch `main` and no commit. It starts no git. */
  init(root: string): void;
  /** This function makes `root` a repository, and puts each of its files in the index with one git start. */
  stageAll(root: string): void;
  /** This function makes `root` a repository, and commits each of its files with two git starts. */
  commitAll(root: string, message?: string): void;
  /**
   * This function gives the commit of `HEAD`, of the branch `branch` or of a full ref, for example `refs/remotes/origin/main`. It reads
   * the files of git, also `packed-refs`, with no git start. It throws for a ref that is not there. `root` can be a bare repository.
   */
  commitOf(root: string, branch?: string): string;
  /**
   * This function makes commits with one git start, and gives the commit of each entry in the same order. It changes no work tree and
   * no index. So use it for a bare repository, or for a ref that no work tree has.
   */
  importCommits(root: string, commits: readonly ImportedCommit[]): string[];
  /**
   * This function makes a bare copy of the repository `root`, and gives its path. The copy is the remote `origin` of `root`, and each
   * branch of `root` tracks its branch there. It starts no git.
   */
  remoteOf(root: string): string;
  /** This function copies the repository `root` with its work tree to a new folder, and gives its path. */
  copy(root: string): string;
  /**
   * This function gives a new copy of the repository that `build` makes. It starts `build` one time for each key, and
   * copies its repository for each call, with no git start. Thus the cases of a file share each fixture repository.
   */
  shared(key: string, build: () => string): string;
  /** This function removes the temporary folder. */
  remove(): void;
}

/** This function writes a file, and makes its folder. An object becomes JSON with a new line at the end. */
function writeFile(root: string, file: string, text: unknown): void {
  mkdirSync(dirname(join(root, file)), { recursive: true });
  writeFileSync(join(root, file), typeof text === "string" ? text : `${JSON.stringify(text, null, 2)}\n`);
}

/** This function gives the folder of git of a work tree, or the folder itself for a bare repository. */
const gitDirOf = (root: string): string => (existsSync(join(root, ".git")) ? join(root, ".git") : root);

/** This function gives the refs of `packed-refs` with their commits. A line of `#` is a header, and a line of `^` is the commit of a tag. */
function packedRefs(dir: string): Map<string, string> {
  const file = join(dir, "packed-refs");
  if (!existsSync(file)) return new Map();
  const lines = readFileSync(file, "utf8").split("\n").filter((line) => /^[0-9a-f]+ /.test(line));
  return new Map(lines.map((line): [string, string] => [line.slice(line.indexOf(" ") + 1), line.slice(0, line.indexOf(" "))]));
}

/** This function gives the text of a ref: a commit, or `ref: ` and the name of another ref. */
function refText(dir: string, ref: string): string | undefined {
  const file = join(dir, ...ref.split("/"));
  return existsSync(file) ? readFileSync(file, "utf8").trim() : packedRefs(dir).get(ref);
}

/** This function gives the commit of a full ref or of `HEAD`. It throws for a ref that is not there. */
function readRef(root: string, ref: string): string {
  const dir = gitDirOf(root);
  const text = refText(dir, ref);
  const commit = text?.startsWith("ref: ") === true ? refText(dir, text.slice("ref: ".length)) : text;
  if (commit === undefined) throw new Error(`${ref} is not a ref of ${root}.`);
  return commit;
}

/** The names of the branches of a folder of git. */
function branchesOf(dir: string): string[] {
  const heads = join(dir, "refs", "heads");
  const loose = existsSync(heads) ? readdirSync(heads, { recursive: true, withFileTypes: true }).filter((entry) => entry.isFile()) : [];
  const names = loose.map((entry) => relative(heads, join(entry.parentPath, entry.name)).split(sep).join("/"));
  const packed = [...packedRefs(dir).keys()].filter((ref) => ref.startsWith("refs/heads/")).map((ref) => ref.slice("refs/heads/".length));
  return [...new Set([...names, ...packed])].sort();
}

/** This function gives a path as `git fast-import` reads it. A path with a quote at its start, or with a new line, needs the quotes of C. */
const importPath = (path: string): string => (/^"|\n/.test(path) ? JSON.stringify(path) : path);

/** This function gives the input of `git fast-import` for the commits. */
function importStream(commits: readonly ImportedCommit[], exists: (ref: string) => boolean): string {
  const data = (text: string): string => `data ${String(Buffer.byteLength(text))}\n${text}\n`;
  const seconds = Math.floor(Date.now() / 1000);
  return commits
    .map((commit) => {
      const from = commit.from ?? (exists(commit.ref) ? `${commit.ref}^0` : undefined);
      const files = Object.entries(commit.files).map(([path, text]) => (text === null ? `D ${importPath(path)}\n` : `M 100644 inline ${importPath(path)}\n${data(text)}`));
      return `commit ${commit.ref}\ncommitter test <test@example.com> ${String(seconds)} +0000\n${data(commit.message ?? "imported")}${from === undefined ? "" : `from ${from}\n`}${files.join("")}\n`;
    })
    .join("");
}

const CONFIG = "[user]\n\tname = test\n\temail = test@example.com\n[commit]\n\tgpgsign = false\n[core]\n\tautocrlf = false\n[gc]\n\tauto = 0\n[maintenance]\n\tauto = false\n";

/** This function gives the fixture repositories of one test file, in a new temporary folder with the prefix `prefix`. */
export function gitFixtures(prefix: string, options: GitFixtureOptions = {}): GitFixtures {
  const temp = mkdtempSync(join(tmpdir(), prefix));
  let folders = 0;
  let template: string | undefined;
  const built = new Map<string, string>();
  const env = fixtureEnv();

  const gitWith = (root: string, input: string | undefined, args: readonly string[]): string => {
    const result = spawnSync("git", [...GIT_OPTIONS, ...args], { cwd: root, encoding: "utf8", env, windowsHide: true, ...(input === undefined ? {} : { input }) });
    if (result.error !== undefined) throw result.error;
    if (result.status !== 0) throw new Error(`git ${args.join(" ")}: ${result.stderr}`);
    return result.stdout;
  };
  const git = (root: string, ...args: string[]): string => gitWith(root, undefined, args);
  const folder = (): string => {
    const root = join(temp, String(folders++));
    mkdirSync(root, { recursive: true });
    return root;
  };
  const init = (root: string): void => {
    if (existsSync(join(root, ".git"))) return;
    if (template === undefined) {
      template = join(temp, "template");
      mkdirSync(template, { recursive: true });
      // An empty template folder gives a .git folder with no sample hooks: fewer files to copy.
      git(template, "init", "-q", "-b", "main", "--template=");
      if (options.config === true) appendFileSync(join(template, ".git", "config"), CONFIG);
    }
    cpSync(join(template, ".git"), join(root, ".git"), { recursive: true });
  };

  const commitOf = (root: string, branch?: string): string => readRef(root, branch === undefined ? "HEAD" : branch.startsWith("refs/") ? branch : `refs/heads/${branch}`);
  const copy = (root: string): string => {
    const to = join(temp, String(folders++));
    cpSync(root, to, { recursive: true });
    return to;
  };

  return {
    temp,
    folder,
    write(root, files) {
      for (const [file, text] of Object.entries(files)) writeFile(root, file, text);
    },
    fixture(files) {
      const root = folder();
      for (const [file, text] of Object.entries(files)) writeFile(root, file, text);
      return root;
    },
    git,
    init,
    stageAll(root) {
      init(root);
      git(root, "add", "-A");
    },
    commitAll(root, message = "first") {
      init(root);
      git(root, "add", "-A");
      git(root, "commit", "-q", "--allow-empty", "-m", message);
    },
    commitOf,
    importCommits(root, commits) {
      const refs = commits.map((commit) => commit.ref);
      if (new Set(refs).size !== refs.length) throw new Error("importCommits: a ref occurs two times. Give each ref one time in a call.");
      const dir = gitDirOf(root);
      gitWith(root, importStream(commits, (ref) => refText(dir, ref) !== undefined), ["-c", "fastimport.unpackLimit=1", "fast-import", "--quiet"]);
      return refs.map((ref) => readRef(root, ref));
    },
    remoteOf(root) {
      const from = join(root, ".git");
      const remote = join(temp, `${String(folders++)}.git`);
      const branches = branchesOf(from);
      cpSync(from, remote, { recursive: true });
      rmSync(join(remote, "index"), { force: true });
      const config = join(remote, "config");
      writeFileSync(config, readFileSync(config, "utf8").replace("bare = false", "bare = true"));
      const url = JSON.stringify(remote);
      const tracks = branches.map((branch) => `[branch ${JSON.stringify(branch)}]\n\tremote = origin\n\tmerge = refs/heads/${branch}\n`).join("");
      appendFileSync(join(from, "config"), `[remote "origin"]\n\turl = ${url}\n\tfetch = +refs/heads/*:refs/remotes/origin/*\n${tracks}`);
      for (const branch of branches) writeFile(from, `refs/remotes/origin/${branch}`, `${readRef(root, `refs/heads/${branch}`)}\n`);
      return remote;
    },
    copy,
    shared(key, build) {
      let root = built.get(key);
      if (root === undefined) {
        root = build();
        built.set(key, root);
      }
      return copy(root);
    },
    remove() {
      rmSync(temp, { recursive: true, force: true });
    },
  };
}
