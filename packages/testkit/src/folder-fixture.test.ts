import { appendFileSync, chmodSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, readlinkSync, renameSync, rmSync, statSync, symlinkSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { random, seedOf } from "@mark1russell7/rigor-generators";
import { context, trace } from "@opentelemetry/api";
import { AsyncLocalStorageContextManager } from "@opentelemetry/context-async-hooks";
import * as fc from "fast-check";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { folderFixture, FolderFixtureError, type FolderFixture } from "./folder-fixture.ts";
import { otelApiOf } from "./otel-api.ts";
import { captureTelemetry } from "./otel.ts";

/** A time well before each test: the base files are not near the time of the copy. */
const OLD = new Date("2026-01-02T03:04:05Z");

const temps: string[] = [];
afterAll(() => {
  for (const temp of temps) rmSync(temp, { recursive: true, force: true });
});

/** This function writes a source tree from a map of paths to texts, with old times, and gives its root. */
function sourceTree(files: Readonly<Record<string, string>>, options: { readonly old?: boolean } = {}): string {
  const root = mkdtempSync(join(tmpdir(), "folder-fixture-source-"));
  temps.push(root);
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), text);
    if (options.old !== false) utimesSync(join(root, path), OLD, OLD);
  }
  return root;
}

/** The state of a tree as data: the kind, the mode and the text or the target of each entry, by path */
function snapshot(root: string): Record<string, string> {
  const out: Record<string, string> = {};
  const walk = (folder: string, prefix: string): void => {
    for (const name of readdirSync(folder).sort()) {
      const path = prefix === "" ? name : `${prefix}/${name}`;
      const full = join(folder, name);
      const stats = lstatSync(full);
      const mode = (stats.mode & 0o7777).toString(8);
      if (stats.isSymbolicLink()) out[path] = `link ${readlinkSync(full)}`;
      else if (stats.isDirectory()) {
        out[path] = `folder ${mode}`;
        walk(full, path);
      } else out[path] = `file ${mode} ${readFileSync(full, "utf8")}`;
    }
  };
  walk(root, "");
  return out;
}

const BASE = {
  "a.txt": "alpha\n",
  "b.txt": "bravo\n",
  "docs/c.md": "# charlie\n",
  "docs/deep/d.json": '{"d":1}\n',
  "src/e.ts": "export const e = 1;\n",
};

describe("folderFixture", () => {
  it("copies the tree one time, with the content of the source", () => {
    const source = sourceTree(BASE);
    const fixture = folderFixture(source);
    try {
      expect(snapshot(fixture.root)).toEqual(snapshot(source));
      expect(fixture.counts()).toMatchObject({ copies: 1, files: 5, folders: 3, links: 0, undos: 0 });
      expect(fixture.counts().bytes).toBe(Object.values(BASE).reduce((sum, text) => sum + Buffer.byteLength(text), 0));
    } finally {
      fixture.close();
    }
  });

  it("puts back a changed file, a removed file and a removed folder, and removes a new file", () => {
    const source = sourceTree(BASE);
    const fixture = folderFixture(source);
    try {
      const { root } = fixture;
      writeFileSync(join(root, "a.txt"), "changed, with a different size\n");
      rmSync(join(root, "b.txt"));
      rmSync(join(root, "docs"), { recursive: true });
      writeFileSync(join(root, "new.txt"), "new\n");
      mkdirSync(join(root, "src/new/deeper"), { recursive: true });
      writeFileSync(join(root, "src/new/deeper/f.txt"), "f\n");

      const report = fixture.undo();
      expect(snapshot(root)).toEqual(snapshot(source));
      expect([...report.restored].sort()).toEqual(["a.txt", "b.txt", "docs", "docs/c.md", "docs/deep", "docs/deep/d.json"]);
      expect([...report.removed].sort()).toEqual(["new.txt", "src/new"]);
      expect(report.hashed).toBe(0);

      const again = fixture.undo();
      expect(again).toMatchObject({ restored: [], removed: [], bytes: 0 });
    } finally {
      fixture.close();
    }
  });

  it("finds a write with the same size, a replaced kind, a changed mode and a changed link", () => {
    const source = sourceTree(BASE);
    symlinkSync("a.txt", join(source, "link"));
    const fixture = folderFixture(source);
    try {
      const { root } = fixture;
      writeFileSync(join(root, "a.txt"), "ALPHA\n");
      rmSync(join(root, "b.txt"));
      mkdirSync(join(root, "b.txt"));
      writeFileSync(join(root, "b.txt/inside"), "x");
      rmSync(join(root, "docs/deep"), { recursive: true });
      writeFileSync(join(root, "docs/deep"), "now a file");
      chmodSync(join(root, "src/e.ts"), 0o600);
      rmSync(join(root, "link"));
      symlinkSync("b.txt", join(root, "link"));

      const report = fixture.undo();
      expect(snapshot(root)).toEqual(snapshot(source));
      expect([...report.restored].sort()).toEqual(["a.txt", "b.txt", "docs/deep", "docs/deep/d.json", "link", "src/e.ts"]);
    } finally {
      fixture.close();
    }
  });

  it("finds a write that keeps the size and the time of a file near the time of the copy, by its hash", () => {
    // The source files are new, so their times are near the time of the copy.
    const source = sourceTree(BASE, { old: false });
    const fixture = folderFixture(source);
    try {
      const file = join(fixture.root, "a.txt");
      const before = statSync(file, { bigint: true });
      writeFileSync(file, "ALPHA\n");
      // The fixture sets the times in seconds with a fraction. The same call gives the same time in nanoseconds.
      utimesSync(file, Number(before.atimeNs) / 1e9, Number(before.mtimeNs) / 1e9);
      expect(statSync(file, { bigint: true }).mtimeNs).toBe(before.mtimeNs);
      const report = fixture.undo();
      expect(report.restored).toEqual(["a.txt"]);
      expect(report.hashed).toBe(5);
      expect(readFileSync(file, "utf8")).toBe("alpha\n");
    } finally {
      fixture.close();
    }
  });

  it("compares the hash of each file with hash all", () => {
    const source = sourceTree(BASE);
    const fixture = folderFixture(source, { hash: "all" });
    try {
      const file = join(fixture.root, "src/e.ts");
      writeFileSync(file, "export const E = 1;\n");
      utimesSync(file, OLD, OLD);
      const report = fixture.undo();
      expect(report.restored).toEqual(["src/e.ts"]);
      expect(report.hashed).toBe(5);
      expect(snapshot(fixture.root)).toEqual(snapshot(source));
    } finally {
      fixture.close();
    }
  });

  it("puts back the entries of a folder with no write permission, and keeps the mode of the folder", () => {
    const source = sourceTree(BASE);
    const fixture = folderFixture(source);
    try {
      const { root } = fixture;
      rmSync(join(root, "docs/c.md"));
      writeFileSync(join(root, "docs/new.txt"), "new");
      chmodSync(join(root, "docs"), 0o500);
      fixture.undo();
      expect(snapshot(root)).toEqual(snapshot(source));
    } finally {
      fixture.close();
    }
  });

  it("copies only the entries that the filter selects, and the undo removes an entry out of the filter", () => {
    const source = sourceTree({ ...BASE, "node_modules/x/index.js": "x" });
    const seen: string[] = [];
    const fixture = folderFixture(source, {
      filter: (path, kind) => {
        seen.push(`${kind} ${path}`);
        return path !== "node_modules";
      },
    });
    try {
      expect(seen).toContain("folder node_modules");
      expect(seen).not.toContain("folder node_modules/x");
      expect(Object.keys(snapshot(fixture.root))).not.toContain("node_modules");
      mkdirSync(join(fixture.root, "node_modules"));
      expect(fixture.undo().removed).toEqual(["node_modules"]);
    } finally {
      fixture.close();
    }
  });

  it("gives a FolderFixtureError when the source changes after the copy, or after close, or for a source that is not a folder", () => {
    const source = sourceTree(BASE);
    const fixture = folderFixture(source);
    writeFileSync(join(source, "a.txt"), "the source changed\n");
    writeFileSync(join(fixture.root, "a.txt"), "the test changed it\n");
    expect(() => fixture.undo()).toThrow(expect.objectContaining({ name: "FolderFixtureError", fault: "source-changed", path: "a.txt" }));
    fixture.close();
    expect(() => fixture.undo()).toThrow(expect.objectContaining({ fault: "closed" }));
    expect(() => folderFixture(join(source, "a.txt"))).toThrow(FolderFixtureError);
    expect(() => folderFixture(source, { hash: "some" as "all" })).toThrow(RangeError);
  });

  it("works with no OpenTelemetry API, and gives other load errors to the caller", () => {
    expect(otelApiOf(() => {
      throw Object.assign(new Error("no package"), { code: "MODULE_NOT_FOUND" });
    })).toBeNull();
    expect(() => otelApiOf(() => {
      throw new Error("broken package");
    })).toThrow("broken package");
  });
});

describe("folderFixture with seeded write plans", () => {
  type Step =
    | { readonly op: "write"; readonly at: number; readonly text: string }
    | { readonly op: "append"; readonly at: number; readonly text: string }
    | { readonly op: "remove"; readonly at: number }
    | { readonly op: "new"; readonly at: number; readonly name: string; readonly text: string }
    | { readonly op: "rename"; readonly at: number; readonly name: string }
    | { readonly op: "chmod"; readonly at: number; readonly mode: number };

  const name = fc.stringMatching(/^[a-z]{1,6}$/);
  const step: fc.Arbitrary<Step> = fc.oneof(
    fc.record({ op: fc.constant("write" as const), at: fc.nat(), text: fc.string({ maxLength: 12 }) }),
    fc.record({ op: fc.constant("append" as const), at: fc.nat(), text: fc.string({ minLength: 1, maxLength: 6 }) }),
    fc.record({ op: fc.constant("remove" as const), at: fc.nat() }),
    fc.record({ op: fc.constant("new" as const), at: fc.nat(), name, text: fc.string({ maxLength: 6 }) }),
    fc.record({ op: fc.constant("rename" as const), at: fc.nat(), name }),
    fc.record({ op: fc.constant("chmod" as const), at: fc.nat(), mode: fc.constantFrom(0o600, 0o644, 0o755, 0o400) }),
  );

  /** This function gives the entries of a tree, with the root as `""`, so that a step can select one by index. */
  const entries = (root: string): string[] => ["", ...Object.keys(snapshot(root))];

  /** This function applies one step to the tree. A step on an entry that is not there does nothing. */
  const apply = (root: string, s: Step): void => {
    const list = entries(root);
    const path = list[s.at % list.length] ?? "";
    const full = join(root, path);
    const stats = lstatSync(full);
    const folder = stats.isDirectory() ? full : dirname(full);
    // A test can write a file that it made read-only. The write opens the file first.
    if ((s.op === "write" || s.op === "append") && stats.isFile() && (stats.mode & 0o200) === 0) chmodSync(full, 0o600);
    switch (s.op) {
      case "write":
        if (stats.isFile()) writeFileSync(full, s.text);
        break;
      case "append":
        if (stats.isFile()) appendFileSync(full, s.text);
        break;
      case "remove":
        if (path !== "") rmSync(full, { recursive: true, force: true });
        break;
      case "new":
        writeFileSync(join(folder, `${s.name}.new`), s.text);
        break;
      case "rename":
        if (path !== "" && lstatSync(join(dirname(full), `${s.name}.moved`), { throwIfNoEntry: false }) === undefined) {
          renameSync(full, join(dirname(full), `${s.name}.moved`));
        }
        break;
      case "chmod":
        if (stats.isFile()) chmodSync(full, s.mode);
        break;
    }
  };

  it("puts the tree back to the base after each plan", async () => {
    const seed = seedOf("folder-fixture-undo");
    // The base tree of each run comes from a seeded draw, with 10 to 40 files in up to 3 levels.
    const draw = random(seed);
    await fc.assert(
      fc.property(fc.array(fc.array(step, { maxLength: 8 }), { minLength: 1, maxLength: 3 }), fc.integer({ min: 10, max: 40 }), (plans, count) => {
        const files: Record<string, string> = {};
        for (let i = 0; i < count; i++) {
          const depth = Math.floor(draw.next() * 3);
          const parts = Array.from({ length: depth }, () => `d${Math.floor(draw.next() * 3)}`);
          files[[...parts, `f${i}.txt`].join("/")] = `file ${i} ${draw.next()}\n`;
        }
        const source = sourceTree(files);
        const base = snapshot(source);
        const fixture = folderFixture(source);
        try {
          for (const plan of plans) {
            for (const s of plan) apply(fixture.root, s);
            fixture.undo();
            expect(snapshot(fixture.root)).toEqual(base);
          }
          expect(fixture.counts().copies).toBe(1);
        } finally {
          fixture.close();
          rmSync(source, { recursive: true, force: true });
        }
      }),
      { seed, numRuns: 40 },
    );
  });
});

describe("the size law of the folder fixture", () => {
  /** The same writes of a test, on a tree of any size */
  const writes = (root: string): void => {
    writeFileSync(join(root, "f0.txt"), "a changed file with a new size\n");
    rmSync(join(root, "f1.txt"));
    writeFileSync(join(root, "new.txt"), "new\n");
  };

  /** This function gives a source tree of `count` files with old times. */
  const tree = (count: number): string => sourceTree(Object.fromEntries(Array.from({ length: count }, (_, i) => [`f${i}.txt`, `file ${i}\n`])));

  it("copies the tree one time, and the copy of an undo grows with the writes, not with the size of the tree", () => {
    const reports = [20, 400].map((count) => {
      const fixture = folderFixture(tree(count));
      try {
        writes(fixture.root);
        const report = fixture.undo();
        return { count, copies: fixture.counts().copies, report };
      } finally {
        fixture.close();
      }
    });
    for (const { count, copies, report } of reports) {
      expect(copies).toBe(1);
      expect(report.restored).toEqual(["f0.txt", "f1.txt"]);
      expect(report.removed).toEqual(["new.txt"]);
      expect(report.hashed).toBe(0);
      // The tree has `count` files: one file less, and one new file.
      expect(report.walked).toBe(count);
    }
    expect(reports[0]?.report.bytes).toBe(reports[1]?.report.bytes);
  });

  describe("one base copy for 5 tests", () => {
    let fixture: FolderFixture;
    beforeAll(() => {
      fixture = folderFixture(tree(50));
    });
    afterEach(() => {
      fixture.undo();
    });
    afterAll(() => fixture.close());

    for (let test = 0; test < 5; test++) {
      it(`test ${test} sees the base, and changes it`, () => {
        expect(readFileSync(join(fixture.root, "f0.txt"), "utf8")).toBe("file 0\n");
        expect(readdirSync(fixture.root)).toHaveLength(50);
        writes(fixture.root);
      });
    }

    it("made one copy for the 5 tests", () => {
      expect(fixture.counts()).toMatchObject({ copies: 1, undos: 5, restored: 10, removed: 5 });
    });
  });
});

describe("the telemetry of the folder fixture", () => {
  // The context manager of the program gives each log record the span of its call, as the SDK of otel-ts does.
  beforeAll(() => {
    context.setGlobalContextManager(new AsyncLocalStorageContextManager().enable());
  });
  afterAll(() => {
    context.disable();
  });

  it("gives a span, metrics and log records for the copy and the undo, in one trace for each", async () => {
    const capture = captureTelemetry();
    const unregister = capture.register();
    try {
      const fixture = folderFixture(sourceTree(BASE));
      writeFileSync(join(fixture.root, "a.txt"), "changed\n!");
      writeFileSync(join(fixture.root, "new.txt"), "new");
      fixture.undo();
      fixture.close();

      const spans = await capture.spans();
      expect(spans.map((span) => span.name)).toEqual(["rigor.folder_fixture.copy", "rigor.folder_fixture.undo", "rigor.folder_fixture.close"]);
      const [copy, undo] = spans;
      expect(copy?.attributes).toMatchObject({ "rigor.folder_fixture.files": 5, "rigor.folder_fixture.folders": 3 });
      expect(undo?.attributes).toMatchObject({ "rigor.folder_fixture.restored": 1, "rigor.folder_fixture.removed": 1, "rigor.folder_fixture.walked": 9 });

      const records = await capture.logRecords();
      expect(records.map((record) => record.body)).toEqual(["folder fixture copy", "folder fixture undo"]);
      expect(records[0]?.spanContext?.traceId).toBe(copy?.spanContext().traceId);
      expect(records[1]?.spanContext?.spanId).toBe(undo?.spanContext().spanId);

      const points = await capture.metricPoints();
      const names = new Set(points.map((point) => point.name));
      expect(names).toEqual(new Set(["rigor.folder_fixture.copies", "rigor.folder_fixture.changes", "rigor.folder_fixture.undo.duration"]));
      const changes = points.filter((point) => point.name === "rigor.folder_fixture.changes").map((point) => point.attributes["rigor.folder_fixture.change"]);
      expect(changes.sort()).toEqual(["removed", "restored"]);
    } finally {
      unregister();
      await capture.shutdown();
    }
  });

  it("gives an error record with the trace link and the error type when an undo fails", async () => {
    const capture = captureTelemetry();
    const unregister = capture.register();
    try {
      const source = sourceTree(BASE);
      const fixture = folderFixture(source);
      writeFileSync(join(source, "b.txt"), "the source changed\n");
      rmSync(join(fixture.root, "b.txt"));
      expect(() => fixture.undo()).toThrow(FolderFixtureError);
      fixture.close();

      const undo = (await capture.spans()).find((span) => span.name === "rigor.folder_fixture.undo");
      expect(undo?.status).toMatchObject({ code: 2 });
      expect(undo?.attributes["error.type"]).toBe("source-changed");
      expect(undo?.events.map((event) => event.name)).toEqual(["exception"]);

      const error = (await capture.logRecords()).find((record) => record.severityText === "ERROR");
      expect(error?.attributes).toMatchObject({ "error.type": "source-changed", "exception.type": "FolderFixtureError", "rigor.folder_fixture.path": "b.txt" });
      expect(error?.spanContext?.spanId).toBe(undo?.spanContext().spanId);

      const points = await capture.metricPoints();
      expect(points.filter((point) => point.name === "rigor.folder_fixture.errors").map((point) => point.attributes)).toEqual([
        { "error.type": "source-changed", "rigor.folder_fixture.operation": "rigor.folder_fixture.undo" },
      ]);
    } finally {
      unregister();
      await capture.shutdown();
      // The global API has no provider after the test.
      expect(trace.getTracerProvider().getTracer("x").startSpan("y").isRecording()).toBe(false);
    }
  });
});
