import assert from "node:assert/strict";
import { test } from "node:test";
import { type ReplayRow, brokenFiles, changeKind, summarize, toolRow } from "./selection-change.ts";

const run = (file: string, failed = false, ms = 100) => ({ file, failed, ms });

test("a source goes back to its old text, and a test, a fixture, a config and a document do not", () => {
  assert.deepEqual(["packages/a/src/x.ts", "packages/a/src/x.test.ts", "packages/a/test/fixtures/x.ts", "packages/a/vitest.config.ts", "README.md", "package.json", "scripts/x.ts"].map(changeKind), ["source", "test", "test", "test", "other", "other", "other"]);
});

test("a file that also fails with the new source is not broken by the old source", () => {
  assert.deepEqual(brokenFiles([run("a"), run("b", true), run("c")], [run("a", true), run("b", true), run("c")]), ["a"]);
});

test("a broken file outside the selection is a miss, and a tool with no selection runs each test", () => {
  const head = [run("a"), run("b"), run("c", false, 300)];
  assert.deepEqual(toolRow(["a"], head, ["a", "b"]), { selected: 1, selectedMs: 100, missed: ["b"], all: false });
  assert.deepEqual(toolRow(null, head, ["a", "b"]), { selected: 3, selectedMs: 500, missed: [], all: true });
});

test("the summary gives the miss rate over the broken files and the share of the time that a tool saves", () => {
  const head = [run("a"), run("b"), run("c", false, 200)];
  const row = (selection: string[] | null): ReplayRow => ({ commit: "1", title: "t", sources: 1, tests: 3, testMs: 400, broken: ["a", "b"], tools: { tool: toolRow(selection, head, ["a", "b"]) } });
  const [summary] = summarize([row(["a"]), row(null)]);
  assert.equal(summary!.missed, 1);
  assert.equal(summary!.missRate!.estimate, 0.25);
  assert.ok(summary!.missRate!.low > 0 && summary!.missRate!.high < 1);
  assert.equal(summary!.savedShare, 1 - 500 / 800);
  assert.equal(summary!.pullsWithMiss, 1);
  assert.equal(summary!.all, 1);
});

test("a replay with no broken file gives no miss rate", () => {
  const row: ReplayRow = { commit: "1", title: "t", sources: 1, tests: 1, testMs: 1, broken: [], tools: { tool: toolRow([], [run("a")], []) } };
  assert.equal(summarize([row])[0]!.missRate, null);
  assert.deepEqual(summarize([]), []);
});
