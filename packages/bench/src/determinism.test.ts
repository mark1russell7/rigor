import { describe, expect, it } from "vitest";
import { type OutputHashes, determinismCaseLine, determinismGate, outputHash, outputHashes, platformName, readOutputHashes } from "./determinism.ts";

const inputs = { small: [3, 1, 2], large: [9, 8, 7, 6] };
const sorted = (v: readonly number[]): number[] => [...v].sort((a, b) => a - b);
const linux = await outputHashes(inputs, sorted, { run: "job-1", platform: "linux-x64-node24" });
const mac = await outputHashes(inputs, sorted, { run: "job-2", platform: "darwin-arm64-node24" });

describe("outputHashes", () => {
  it("gives one hash for each input, and it hashes a text, bytes and a record", async () => {
    expect(linux.unstable).toEqual([]);
    expect(linux.hashes).toEqual({ small: outputHash([1, 2, 3]), large: outputHash([6, 7, 8, 9]) });
    expect(outputHash("abc")).toBe("ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");
    expect(outputHash(new TextEncoder().encode("abc"))).toBe(outputHash("abc"));
    expect(outputHash({ a: 1, b: 2 })).toBe(outputHash({ b: 2, a: 1 }));
    expect(platformName({ platform: "linux", arch: "x64", versions: { node: "24.3.1" } })).toBe("linux-x64-node24");
  });

  it("finds a state that stays between two runs, and an output that depends on the order of the inputs", async () => {
    let count = 0;
    const counter = await outputHashes(inputs, () => count++, { run: "a" });
    expect(counter.unstable).toEqual(["small", "large"]);
    let last = "none";
    const order = await outputHashes(
      new Map([["x", 1], ["y", 2], ["z", 3]]),
      (_, name) => {
        const before = last;
        last = name;
        return before === "none" ? "start" : before;
      },
      { run: "a" },
    );
    expect(order.unstable).toContain("y");
    const once = await outputHashes(inputs, () => count++, { run: "a", repeats: 1 });
    expect(once.unstable).toEqual([]);
  });

  it("refuses no inputs and a bad count of repeats", async () => {
    await expect(outputHashes({}, sorted, { run: "a" })).rejects.toThrow("the list of inputs is empty");
    await expect(outputHashes(inputs, sorted, { run: "a", repeats: 0 })).rejects.toThrow("not 0");
  });
});

describe("readOutputHashes", () => {
  it("reads its own record back, and it refuses each bad field", () => {
    expect(readOutputHashes(JSON.parse(JSON.stringify(linux)))).toEqual(linux);
    for (const [bad, words] of [
      [null, "not an object"],
      [{ ...linux, schema: "x" }, "the schema"],
      [{ ...linux, run: "" }, "field run"],
      [{ ...linux, platform: 1 }, "field platform"],
      [{ ...linux, hashes: [] }, "field hashes"],
      [{ ...linux, hashes: { small: "12" } }, 'the hash of "small"'],
      [{ ...linux, unstable: ["other"] }, "field unstable"],
    ] as const) expect(() => readOutputHashes(bad)).toThrow(words);
  });
});

describe("determinismGate", () => {
  const change = (record: OutputHashes, name: string, hash: string): OutputHashes => ({ ...record, hashes: { ...record.hashes, [name]: hash } });

  it("passes when each record has the same hash of each input", () => {
    const gate = determinismGate([linux, mac]);
    expect(gate.outcome).toBe("pass");
    expect(gate.platforms).toEqual(["linux-x64-node24", "darwin-arm64-node24"]);
  });

  it("blocks one different hash, and it names the platforms and the runs", () => {
    const gate = determinismGate([linux, { ...linux, run: "job-3" }, change(mac, "small", outputHash("other"))]);
    expect(gate.outcome).toBe("block");
    expect(gate.blocks).toEqual(["small"]);
    const small = gate.cases.find((c) => c.case === "small")!;
    expect(small.hashes.map((h) => h.runs)).toEqual([["job-1", "job-3"], ["job-2"]]);
    expect(determinismCaseLine(small)).toContain("darwin-arm64-node24 (job-2)");
  });

  it("blocks an unstable input and a hash that is not the expected hash", () => {
    expect(determinismGate([{ ...linux, unstable: ["large"] }, mac]).blocks).toEqual(["large"]);
    expect(determinismGate([linux, mac], { expect: { small: outputHash("old") } }).blocks).toEqual(["small"]);
    expect(determinismGate([linux, mac], { expect: linux.hashes }).outcome).toBe("pass");
  });

  it("cannot decide with one record, a missing input, a missing platform or a missing expected input", () => {
    expect(determinismGate([linux]).outcome).toBe("no read");
    expect(determinismGate([linux], { minimum: 1 }).outcome).toBe("pass");
    expect(determinismGate([]).outcome).toBe("no read");
    const { small: _small, ...rest } = mac.hashes;
    expect(determinismGate([linux, { ...mac, hashes: rest }]).noRead).toEqual(["small"]);
    expect(determinismGate([linux, mac], { platforms: ["win32-x64-node24"] }).cases[0]!.reason).toContain("win32-x64-node24");
    expect(determinismGate([linux, mac], { expect: { third: outputHash("x") } }).noRead).toEqual(["third"]);
  });

  it("refuses two records with one name", () => {
    expect(() => determinismGate([linux, linux])).toThrow('"job-1"');
    expect(() => determinismGate([linux], { minimum: 0 })).toThrow("not 0");
  });
});
