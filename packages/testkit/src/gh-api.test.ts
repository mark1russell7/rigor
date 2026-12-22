import { describe, expect, it } from "vitest";
import { ghApi, GH_OUTPUT_LIMIT, rawFileArgs } from "./gh-api.ts";

/** This function gives a stand-in of `gh api` that starts the code with the arguments. */
const fake = (code: string): [string, ...string[]] => [process.execPath, "-e", code, "--"];

describe("ghApi", () => {
  it("gives the whole output when a chunk ends inside a character", async () => {
    const code = `const b = Buffer.from("[\\"größe 中𝄞\\"]"); let i = 0; const next = () => { if (i < b.length) process.stdout.write(b.subarray(i, ++i), () => setTimeout(next, 2)); }; next();`;
    expect(JSON.parse(await ghApi([], { command: fake(code) }))).toEqual(["größe 中𝄞"]);
  });

  it("passes the arguments with no shell", async () => {
    expect(JSON.parse(await ghApi(["a b", "$HOME"], { command: fake(`console.log(JSON.stringify(process.argv.slice(1)))`) }))).toEqual(["a b", "$HOME"]);
  });

  it("names the limit for an output over it, and passes an output at it", async () => {
    // The text has 40 characters of 3 bytes: 120 bytes.
    const command = fake(`process.stdout.write("中".repeat(40))`);
    expect(await ghApi([], { command, maxBytes: 120 })).toBe("中".repeat(40));
    await expect(ghApi([], { command, maxBytes: 119 })).rejects.toThrow(new RangeError(`${command.join(" ")}: the output is larger than 119 bytes.`));
    expect(GH_OUTPUT_LIMIT).toBeGreaterThan(100_000_000);
  });

  it("gives the reason of a command that fails, and of a program that is not there", async () => {
    await expect(ghApi([], { command: fake(`console.error("HTTP 404"); process.exitCode = 1;`) })).rejects.toThrow(/: HTTP 404$/);
    await expect(ghApi([], { command: ["no-such-program-of-the-test"] })).rejects.toThrow(/ENOENT/);
  });
});

describe("rawFileArgs", () => {
  it("names the file, and the encoded ref", () => {
    const source = { repo: "owner/name", path: "docs/rigs.json" };
    expect(rawFileArgs(source).at(-1)).toBe("repos/owner/name/contents/docs/rigs.json");
    expect(rawFileArgs(source, "a/b&c").at(-1)).toBe("repos/owner/name/contents/docs/rigs.json?ref=a%2Fb%26c");
  });
});
