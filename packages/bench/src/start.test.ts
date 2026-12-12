// The tests of the standard input of startProcess. Each test starts a small Node child, so each test is short.
import { describe, expect, it } from "vitest";
import { startProcess } from "./start.ts";

/** The limits of each child. */
const LIMITS = { timeoutMs: 30_000, maxBuffer: 1 << 24 };

/** A child that writes its standard input to its standard output. */
const ECHO = [process.execPath, "-e", "process.stdin.pipe(process.stdout)"];

/** A child that writes the count of the bytes of its standard input at the end of the input. */
const COUNT = [process.execPath, "-e", "let n = 0; process.stdin.on('data', (c) => { n += c.length; }).on('end', () => console.log(n));"];

describe("startProcess with an input", () => {
  it("gives the text or the bytes of the input to the child, and then the end of the input", async () => {
    const text = '{"jsonrpc":"2.0","id":1,"method":"initialize"}\nline 2\n';
    expect(await startProcess(ECHO, { ...LIMITS, input: text })).toMatchObject({ stdout: text, code: 0 });
    const bytes = Uint8Array.from({ length: 70_000 }, (_, index) => index % 251);
    const exit = await startProcess(COUNT, { ...LIMITS, input: bytes });
    expect(exit).toMatchObject({ stdout: "70000\n", code: 0 });
    expect(exit.error).toBeUndefined();
  });

  it("gives the end of the input at once for no input and for an empty input", async () => {
    expect(await startProcess(COUNT, LIMITS)).toMatchObject({ stdout: "0\n", code: 0, timedOut: false });
    expect(await startProcess(COUNT, { ...LIMITS, input: "" })).toMatchObject({ stdout: "0\n", code: 0, timedOut: false });
  });

  it("gives the code of a child that ends before it reads its input, with no fault", async () => {
    const exit = await startProcess([process.execPath, "-e", "process.exitCode = 5"], { ...LIMITS, input: "x".repeat(8 << 20) });
    expect(exit).toMatchObject({ code: 5, timedOut: false });
    expect(exit.error).toBeUndefined();
  });
});

describe("startProcess with an output in chunks", () => {
  it("joins a character and a line that two writes of the child split", async () => {
    // The child writes the first byte of "é" and half of a JSON line, waits, and then writes the rest.
    const child = [
      process.execPath,
      "-e",
      "process.stdout.write(Buffer.from([0x7b, 0x22, 0x74, 0x22, 0x3a, 0x22, 0xc3])); setTimeout(() => process.stdout.write(Buffer.from([0xa9, 0x22, 0x7d, 0x0a])), 100);",
    ];
    const exit = await startProcess(child, LIMITS);
    expect(exit).toMatchObject({ stdout: '{"t":"é"}\n', code: 0, timedOut: false });
    expect(exit.error).toBeUndefined();
  });

  it("stops a child at the output limit, also when the child writes with no end", async () => {
    // The child writes 1,000 bytes each millisecond and never ends. Only the output limit stops it before the time limit.
    const child = [process.execPath, "-e", "setInterval(() => process.stdout.write('x'.repeat(1000)), 1);"];
    const exit = await startProcess(child, { timeoutMs: 60_000, maxBuffer: 10_000 });
    expect(exit.timedOut).toBe(false);
    expect(exit.error).toBe("an output is more than 10000 bytes");
    expect(Buffer.byteLength(exit.stdout)).toBeLessThanOrEqual(10_000);
  });
});
