import { describe, expect, it } from "vitest";
import { runScript, SCRIPT_TAIL } from "./script-run.ts";

const node = (code: string): string[] => ["--input-type=module", "-e", code];

describe("runScript", () => {
  it("keeps the end of an output that is larger than the tail, and the script goes to its end", async () => {
    // Each write is 65,537 bytes of a character of 3 bytes and one of 1 byte, so the chunks of the pipe end inside a character.
    const code = `const part = "中".repeat(21845) + "a\\n"; for (let i = 0; i < 40; i++) process.stdout.write(part); process.stdout.write("the last line é中𝄞"); process.stderr.write("fault"); process.exitCode = 3;`;
    const end = await runScript(node(code), { cwd: process.cwd(), tail: 100 });
    expect(end).toEqual({ status: 3, output: `${"中".repeat(100 - "a\nthe last line é中𝄞".length)}a\nthe last line é中𝄞fault` });
  });

  it("gives the whole of a small output", async () => {
    expect(await runScript(node(`console.log("one"); console.error("two");`), { cwd: process.cwd() })).toEqual({ status: 0, output: "one\ntwo\n" });
    expect(SCRIPT_TAIL).toBe(65_536);
  });

  it("stops a script that takes too long, and tells the limit", async () => {
    const end = await runScript(node(`process.stdout.write("start"); setInterval(() => {}, 1000);`), { cwd: process.cwd(), timeoutMs: 700 });
    expect(end).toMatchObject({ status: null, error: "the script did not end in 700 ms" });
  });

  it("gives the reason when the process does not start", async () => {
    const end = await runScript(node(""), { cwd: "/no/such/folder" });
    expect(end.status).toBeNull();
    expect(end.error).toMatch(/ENOENT/);
  });
});
