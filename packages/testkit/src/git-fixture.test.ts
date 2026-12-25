import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { gitFixtures } from "./git-fixture.ts";
import { startsOf } from "./process-starts.ts";

const repos = gitFixtures("rigor-testkit-git-fixture-");
afterAll(() => repos.remove());

/** This function gives the count of the git starts of `run`. */
function gitStarts(run: () => void): number {
  const before = startsOf("git");
  run();
  return startsOf("git") - before;
}

describe("gitFixtures", () => {
  it("makes the empty repository of the file one time, and copies it for each case with no git start", () => {
    const first = repos.folder();
    const second = repos.folder();
    expect(gitStarts(() => repos.init(first))).toBe(1);
    expect(gitStarts(() => repos.init(second))).toBe(0);
    expect(gitStarts(() => repos.init(second))).toBe(0);
    expect(repos.git(second, "symbolic-ref", "HEAD").trim()).toBe("refs/heads/main");
    expect(existsSync(join(second, ".git", "hooks", "pre-commit.sample"))).toBe(false);
  });

  it("stages each file with one git start", () => {
    const root = repos.fixture({ "package.json": { name: "a" }, "src/a.ts": "export const a = 1;\n" });
    expect(gitStarts(() => repos.stageAll(root))).toBe(1);
    expect(repos.git(root, "ls-files").trim().split("\n")).toEqual(["package.json", "src/a.ts"]);
  });

  it("commits each file with two git starts, and copies a repository with its work tree and no git start", () => {
    const root = repos.fixture({ "a.txt": "a\n" });
    expect(gitStarts(() => repos.commitAll(root, "the first"))).toBe(2);
    let copy = "";
    expect(gitStarts(() => (copy = repos.copy(root)))).toBe(0);
    expect(repos.git(copy, "log", "-1", "--format=%s").trim()).toBe("the first");
    repos.write(copy, { "b.txt": "b\n" });
    repos.commitAll(copy, "the second");
    expect(repos.git(root, "log", "-1", "--format=%s").trim()).toBe("the first");
  });

  it("reads the commit of HEAD and of a branch with no git start, also on a detached HEAD", () => {
    const root = repos.fixture({ "a.txt": "a\n" });
    repos.commitAll(root);
    const main = repos.git(root, "rev-parse", "HEAD").trim();
    expect(gitStarts(() => expect(repos.commitOf(root)).toBe(main))).toBe(0);
    expect(repos.commitOf(root, "main")).toBe(main);
    repos.git(root, "switch", "-q", "--detach", "main");
    expect(gitStarts(() => expect(repos.commitOf(root)).toBe(main))).toBe(0);
    repos.git(root, "pack-refs", "--all");
    expect(gitStarts(() => expect(repos.commitOf(root, "main")).toBe(main))).toBe(0);
    expect(repos.commitOf(root, "refs/heads/main")).toBe(main);
    expect(() => repos.commitOf(root, "none")).toThrow(`refs/heads/none is not a ref of ${root}.`);
  });

  it("reads the commit of an annotated tag line and of a loose ref above a packed one", () => {
    const root = repos.fixture({ "a.txt": "a\n" });
    repos.commitAll(root);
    repos.git(root, "tag", "-a", "v1", "-m", "v1");
    repos.git(root, "pack-refs", "--all");
    expect(repos.commitOf(root, "refs/tags/v1")).toBe(repos.git(root, "rev-parse", "refs/tags/v1").trim());
    repos.write(root, { "b.txt": "b\n" });
    repos.commitAll(root, "the second");
    expect(repos.commitOf(root, "main")).toBe(repos.git(root, "rev-parse", "main").trim());
  });

  it("makes many commits with one git start, and changes no work tree", () => {
    const root = repos.fixture({ "a.txt": "a\n", "b.txt": "b\n" });
    repos.commitAll(root);
    const first = repos.commitOf(root);
    let made: string[] = [];
    const starts = gitStarts(() => {
      made = repos.importCommits(root, [
        { ref: "refs/heads/one", from: first, message: "über", files: { "a.txt": "new ü\n", "b.txt": null, "x y/c.txt": "c", '"q"': "q" } },
        { ref: "refs/heads/two", files: { "only.txt": "" } },
        { ref: "refs/heads/three", from: "refs/heads/one", files: {} },
      ]);
    });
    expect(starts).toBe(1);
    expect(made).toEqual(["one", "two", "three"].map((branch) => repos.git(root, "rev-parse", branch).trim()));
    expect(repos.git(root, "show", "one:a.txt")).toBe("new ü\n");
    expect(repos.git(root, "ls-tree", "-r", "-z", "--name-only", "one").split("\0").filter((path) => path !== "").sort()).toEqual(['"q"', "a.txt", "x y/c.txt"]);
    expect(repos.git(root, "log", "--format=%s", "one").trim()).toBe("über\nfirst");
    expect(repos.git(root, "log", "--format=%s", "two").trim()).toBe("imported");
    expect(repos.git(root, "rev-parse", "three^").trim()).toBe(made[0]);
    expect(repos.git(root, "status", "--porcelain")).toBe("");
    const [next] = repos.importCommits(root, [{ ref: "refs/heads/two", files: { "more.txt": "m" } }]);
    expect(repos.git(root, "rev-parse", "two^").trim()).toBe(made[1]);
    expect(repos.commitOf(root, "two")).toBe(next);
    expect(() => repos.importCommits(root, [{ ref: "refs/heads/a", files: {} }, { ref: "refs/heads/a", files: {} }])).toThrow("a ref occurs two times");
  });

  it("makes a bare remote with no git start, and a commit in it reaches the work tree by a fetch", () => {
    const root = repos.fixture({ "a.txt": "a\n" });
    repos.commitAll(root);
    repos.git(root, "branch", "feat/x");
    repos.git(root, "pack-refs", "--all");
    repos.git(root, "branch", "loose");
    let remote = "";
    expect(gitStarts(() => (remote = repos.remoteOf(root)))).toBe(0);
    expect(repos.git(remote, "rev-parse", "--is-bare-repository").trim()).toBe("true");
    expect(repos.git(root, "rev-parse", "--abbrev-ref", "main@{upstream}").trim()).toBe("origin/main");
    expect(repos.commitOf(root, "refs/remotes/origin/feat/x")).toBe(repos.commitOf(root));
    expect(repos.git(root, "status", "-sb").trim()).toBe("## main...origin/main");
    const [pushed] = repos.importCommits(remote, [{ ref: "refs/heads/main", files: { "b.txt": "b\n" } }]);
    expect(repos.commitOf(root)).not.toBe(pushed);
    repos.git(root, "pull", "-q", "--ff-only");
    expect(repos.commitOf(root)).toBe(pushed);
    expect(existsSync(join(root, "b.txt"))).toBe(true);
  });

  it("builds a shared repository one time for each key, and gives each call its own copy", () => {
    let builds = 0;
    const build = (): string => {
      builds++;
      const root = repos.fixture({ "a.txt": "a\n" });
      repos.commitAll(root);
      return root;
    };
    const first = repos.shared("one", build);
    let second = "";
    expect(gitStarts(() => (second = repos.shared("one", build)))).toBe(0);
    expect(builds).toBe(1);
    expect(second).not.toBe(first);
    repos.write(first, { "b.txt": "b\n" });
    expect(existsSync(join(second, "b.txt"))).toBe(false);
    repos.shared("two", build);
    expect(builds).toBe(2);
  });

  it("gives the identity of the tests to the git of the code under test with the option config", () => {
    const mine = gitFixtures("rigor-testkit-git-config-", { config: true });
    const env = { ...process.env, GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_SYSTEM: "/dev/null" };
    const commit = (root: string): number | null => spawnSync("git", ["-c", "user.useConfigOnly=true", "commit", "-q", "--allow-empty", "-m", "a"], { cwd: root, env }).status;
    const root = mine.folder();
    mine.init(root);
    expect(commit(root)).toBe(0);
    expect(mine.git(root, "log", "-1", "--format=%ae").trim()).toBe("test@example.com");
    mine.remove();
    const bare = repos.folder();
    repos.init(bare);
    expect(commit(bare)).not.toBe(0);
  });
});
