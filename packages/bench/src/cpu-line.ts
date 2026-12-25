/**
 * The CPU line of a CI job: one line in its log with the CPU model and the facts of the processor.
 *
 * The time of a job depends on the computer that it gets. With this line in each log, a reader can group the times of old jobs by
 * CPU model. Then `speedsOfModels` can tell if one model name has two speeds. The facts are the stepping, the MHz and the
 * count of the cores, and the microcode, the cache size, the bogomips and the hypervisor flag.
 *
 * A guest cannot see the power limit of its host or the load of a neighbour. So equal facts do not prove one speed.
 * The functions have no I/O: the caller reads `/proc/cpuinfo` and prints the line.
 */
import { cpuInfoMachine, cpuName } from "./machine.ts";

/** The start of the CPU line. */
export const CPU_MODEL_PREFIX = "cpu model: ";

/** This function gives the value of a key of the first processor in the text of `/proc/cpuinfo`, or `unknown`. */
function field(text: string, key: string): string {
  for (const line of text.split("\n")) {
    const colon = line.indexOf(":");
    if (colon < 0 || line.slice(0, colon).trim() !== key) continue;
    const value = line.slice(colon + 1).trim();
    return value === "" ? "unknown" : value;
  }
  return "unknown";
}

function hypervisor(text: string): string {
  const flags = field(text, "flags");
  if (flags === "unknown") return "unknown";
  return flags.split(/\s+/).includes("hypervisor") ? "yes" : "no";
}

/**
 * This function gives the CPU line for the text of `/proc/cpuinfo` and the list of `os.cpus()`. On a system with no such file, give an
 * empty text: then the model comes from the list. An ARM file has no line `model name`, so `cpuName` gives the name from the part number.
 * The facts after the model are in a fixed order.
 */
export function cpuModelLine(text: string, cores: readonly { readonly model: string }[]): string {
  const model = field(text, "model name");
  const facts = [
    `stepping ${field(text, "stepping")}`,
    `MHz ${field(text, "cpu MHz")}`,
    `cores ${cores.length}`,
    `microcode ${field(text, "microcode")}`,
    `cache ${field(text, "cache size")}`,
    `bogomips ${field(text, "bogomips")}`,
    `hypervisor ${hypervisor(text)}`,
  ];
  return `${CPU_MODEL_PREFIX}${model === "unknown" ? cpuName(cores[0]?.model, cpuInfoMachine(text)) : model}; ${facts.join("; ")}`;
}

/** The model and the facts of a CPU line. A fact with the value `unknown` is not in `facts`. */
export interface CpuFacts {
  readonly model: string;
  readonly facts: Readonly<Record<string, string>>;
}

/** This function gives the model and the facts of the first CPU line in the log of a job. It gives null when the log has no such line or no model. */
export function cpuFactsOfLog(log: string): CpuFacts | null {
  const at = log.indexOf(CPU_MODEL_PREFIX);
  if (at < 0) return null;
  const start = at + CPU_MODEL_PREFIX.length;
  const end = log.slice(start).search(/[\r\n]/);
  const [model = "", ...parts] = (end < 0 ? log.slice(start) : log.slice(start, start + end)).split(";").map((part) => part.trim());
  if (model === "" || model === "unknown") return null;
  const facts: [string, string][] = [];
  for (const part of parts) {
    const space = part.indexOf(" ");
    const value = space < 0 ? "" : part.slice(space + 1).trim();
    if (value !== "" && value !== "unknown") facts.push([part.slice(0, space), value]);
  }
  return { model, facts: Object.fromEntries(facts) };
}

/** This function gives the model of the first CPU line in the log of a job. It gives null when the log has no such line or no model. */
export function cpuModelOfLog(log: string): string | null {
  return cpuFactsOfLog(log)?.model ?? null;
}
