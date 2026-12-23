import { cpus } from "node:os";
import { describe, expect, it } from "vitest";
import { benchEnv } from "./fresh.ts";
import { cpuInfoMachine, cpuName } from "./machine.ts";

/** A made-up file with two processors. The second one has other values, so the parser must read only the first. */
const CPUINFO = [
  "processor\t: 0",
  "vendor_id\t: AuthenticAMD",
  "cpu family\t: 25",
  "model\t\t: 17",
  "model name\t: Test CPU 9000",
  "stepping\t: 1",
  "microcode\t: 0xa101144",
  "cpu MHz\t\t: 2445.406",
  "cache size\t: 1024 KB",
  "flags\t\t: fpu vme",
  "",
  "processor\t: 1",
  "cpu family\t: 26",
  "model\t\t: 2",
  "stepping\t: 0",
  "microcode\t: 0xb000000",
  "cache size\t: 2048 KB",
  "",
].join("\n");

describe("cpuInfoMachine", () => {
  it("gives the fields of the first processor", () => {
    expect(cpuInfoMachine(CPUINFO)).toEqual({ family: "25", model: "17", stepping: "1", microcode: "0xa101144", cacheKb: 1024 });
  });

  it("reads CRLF lines and a blank first block", () => {
    expect(cpuInfoMachine(`\r\n\r\n${CPUINFO.replaceAll("\n", "\r\n")}`)).toEqual({ family: "25", model: "17", stepping: "1", microcode: "0xa101144", cacheKb: 1024 });
  });

  it("gives the four fields of an ARM CPU", () => {
    const arm = [
      "processor\t: 0",
      "BogoMIPS\t: 2000.00",
      "Features\t: fp asimd",
      "CPU implementer\t: 0x41",
      "CPU architecture: 8",
      "CPU variant\t: 0x3",
      "CPU part\t: 0xd0c",
      "CPU revision\t: 1",
      "",
      "processor\t: 1",
      "CPU part\t: 0xd40",
      "",
    ].join("\n");
    expect(cpuInfoMachine(arm)).toEqual({ implementer: "0x41", part: "0xd0c", variant: "0x3", revision: "1" });
  });

  it("gives no clock speed, because the speed of the file changes in one job", () => {
    expect(Object.keys(cpuInfoMachine(CPUINFO) ?? {})).not.toContain("mhz");
  });

  it("leaves out each field that the file does not give, and a cache size in another unit", () => {
    expect(cpuInfoMachine("processor\t: 0\nmicrocode\t: 0x1\ncache size\t: 1 MB\n")).toEqual({ microcode: "0x1" });
    expect(cpuInfoMachine("processor\t: 0\nstepping\t:\n")).toBeUndefined();
  });

  it("gives undefined for a file with none of the fields", () => {
    expect(cpuInfoMachine("")).toBeUndefined();
    expect(cpuInfoMachine("processor\t: 0\nBogoMIPS\t: 50.00\n")).toBeUndefined();
  });
});

describe("benchEnv on this system", () => {
  it("gives the field machine only on Linux", () => {
    const env = benchEnv();
    if (process.platform !== "linux") expect("machine" in env).toBe(false);
    else if (env.machine !== undefined) expect(Object.keys(env.machine).length).toBeGreaterThan(0);
  });
});

describe("cpuName", () => {
  const arm = (part: string, implementer = "0x41") => cpuInfoMachine(`processor\t: 0\nCPU implementer\t: ${implementer}\nCPU part\t: ${part}\n`);

  it("gives the model of the system when the system gives one", () => {
    expect(cpuName(" AMD EPYC 7763 64-Core Processor ", cpuInfoMachine(CPUINFO))).toBe("AMD EPYC 7763 64-Core Processor");
    expect(cpuName("Neoverse-N1", arm("0xd49"))).toBe("Neoverse-N1");
  });

  it.each([
    ["0xd0c", "Neoverse-N1"],
    ["0xd49", "Neoverse-N2"],
  ])("gives the name of the part %s of an ARM CPU with no model", (part, name) => {
    for (const model of ["unknown", "", undefined]) expect(cpuName(model, arm(part))).toBe(name);
  });

  it("gives the numbers of a part with no name, so two models do not have one name", () => {
    expect(cpuName("unknown", arm("0xd99"))).toBe("ARM 0x41 0xd99");
    // The part numbers are those of one implementer.
    expect(cpuName("unknown", arm("0xd49", "0x51"))).toBe("ARM 0x51 0xd49");
    expect(cpuName("unknown", arm("toString"))).toBe("ARM 0x41 toString");
  });

  it("gives unknown when neither the system nor the file has a name", () => {
    expect(cpuName("unknown", undefined)).toBe("unknown");
    expect(cpuName(undefined, cpuInfoMachine(CPUINFO))).toBe("unknown");
  });

  it("is the name of the computer of this process", () => {
    const env = benchEnv();
    expect(env.cpu).toBe(cpuName(cpus()[0]?.model, env.machine));
  });
});
