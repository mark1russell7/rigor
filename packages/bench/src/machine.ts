/**
 * The kind of a machine inside one CPU model: the fields of `/proc/cpuinfo` that can split the jobs of one model.
 * The parser is pure. `benchEnv` of the entry /fresh reads the file on Linux and gives the result.
 */

/**
 * The kind of the machine of a job, from the first processor of `/proc/cpuinfo`. Each field is absent when the file does not give it.
 * An x86 file gives the first five fields, and an ARM file gives the last four.
 * Two jobs on one CPU model can have two levels of time. These fields can tell the two kinds apart.
 * The record has no clock speed. The `cpu MHz` of the file is the speed at the time of the read, so it changes in one job.
 */
export interface BenchMachine {
  /** The CPU family, for example `"25"`. */
  readonly family?: string;
  /** The model number of the CPU, for example `"17"`. It is not the name of the model. */
  readonly model?: string;
  /** The stepping of the CPU, for example `"1"`. */
  readonly stepping?: string;
  /** The microcode version, for example `"0xa101144"`. */
  readonly microcode?: string;
  /** The cache size of the line `cache size`, in KB. */
  readonly cacheKb?: number;
  /** The implementer of an ARM CPU, for example `"0x41"`. An x86 file has no such line. */
  readonly implementer?: string;
  /** The part number of an ARM CPU, for example `"0xd0c"`. */
  readonly part?: string;
  /** The variant of an ARM CPU, for example `"0x3"`. */
  readonly variant?: string;
  /** The revision of an ARM CPU, for example `"1"`. */
  readonly revision?: string;
}

/** The fields of the file, by their names in it. */
const TEXT_FIELDS = [
  ["cpu family", "family"],
  ["model", "model"],
  ["stepping", "stepping"],
  ["microcode", "microcode"],
  ["CPU implementer", "implementer"],
  ["CPU part", "part"],
  ["CPU variant", "variant"],
  ["CPU revision", "revision"],
] as const;

/**
 * This function gives the kind of the machine from the text of `/proc/cpuinfo`. It reads only the first processor.
 * It gives `undefined` when the text has none of the fields.
 *
 * @param text - The text of `/proc/cpuinfo`
 * @returns The fields of the first processor, or `undefined`
 */
export function cpuInfoMachine(text: string): BenchMachine | undefined {
  const first = text.split(/\r?\n\s*\r?\n/).find((block) => block.trim() !== "") ?? "";
  const lines = new Map<string, string>();
  for (const line of first.split(/\r?\n/)) {
    const colon = line.indexOf(":");
    if (colon < 0) continue;
    const key = line.slice(0, colon).trim();
    const value = line.slice(colon + 1).trim();
    if (key !== "" && value !== "" && !lines.has(key)) lines.set(key, value);
  }
  const out: { -readonly [K in keyof BenchMachine]: BenchMachine[K] } = {};
  for (const [name, field] of TEXT_FIELDS) {
    const value = lines.get(name);
    if (value !== undefined) out[field] = value;
  }
  // The line is, for example, "cache size : 32768 KB". Another unit or form gives no field.
  const cache = /^(\d+(?:\.\d+)?)\s*KB$/i.exec(lines.get("cache size") ?? "");
  if (cache !== null) out.cacheKb = Number(cache[1]);
  return Object.keys(out).length === 0 ? undefined : out;
}

/** The implementer of the CPUs that Arm designs. */
const ARM = "0x41";

/** The names of the server CPUs of Arm, by their part numbers. The texts are the names that Node gives for the parts that it knows. */
const ARM_PARTS: Readonly<Record<string, string>> = {
  "0xd0c": "Neoverse-N1",
  "0xd40": "Neoverse-V1",
  "0xd49": "Neoverse-N2",
  "0xd4f": "Neoverse-V2",
  "0xd84": "Neoverse-V3",
  "0xd8e": "Neoverse-N3",
};

/**
 * This function gives the name of a CPU. The model of the system is the name when the system gives one.
 *
 * An ARM file has no line `model name`, so Node gives `unknown` for a part that it does not know. Then the name comes from
 * the part number. A part with no name gives its numbers, for example `ARM 0x41 0xd99`, so two CPU models do not have one name.
 *
 * @param model - The model of the first CPU from `os.cpus()`
 * @param machine - The fields of the first processor
 * @returns The name of the CPU, or `unknown`
 */
export function cpuName(model: string | undefined, machine: BenchMachine | undefined): string {
  const name = model?.trim() ?? "";
  if (name !== "" && name !== "unknown") return name;
  const { implementer, part } = machine ?? {};
  if (implementer === undefined || part === undefined) return "unknown";
  const known = implementer === ARM && Object.hasOwn(ARM_PARTS, part) ? ARM_PARTS[part] : undefined;
  return known ?? `ARM ${implementer} ${part}`;
}
