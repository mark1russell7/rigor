/**
 * The options of a bench program. Each bench had its own small function that reads one flag. A typing error in a name then
 * gave the default without a word, and a wrong number gave `NaN` rounds. This file has one reader for all of them. The program
 * tells its options as data: a name, a type, a default and a text. Each word of the command that does not fit is a fault.
 */
import { type Result, err, ok } from "@mark1russell7/optional";

/** The fields of each option that takes a value. */
export interface BenchValueOption {
  /** What the option sets, as one sentence for the usage text. */
  readonly text: string;
  /** The word between `<` and `>` in the usage text. The default is the type. */
  readonly placeholder?: string;
  /** The value is `true` when the program cannot start without the option. An option with `required` has no default. */
  readonly required?: boolean;
  /**
   * The value is `true` when an empty value is the same as no option. A workflow gives an empty value for an input that
   * nobody filled in. Without this field, an empty value is a fault.
   */
  readonly emptyIsDefault?: boolean;
}

/** An option with one text, for example a folder. With `choices`, each other text is a fault. */
export interface BenchTextOption extends BenchValueOption {
  readonly type: "text";
  readonly default?: string;
  readonly choices?: readonly string[];
}

/** An option with a list of texts with commas between them, for example the names of the cases. */
export interface BenchTextsOption extends BenchValueOption {
  readonly type: "texts";
  readonly default?: readonly string[];
  readonly choices?: readonly string[];
}

/** An option with one number. The type `integer` takes only safe integers. The two limits are in the range. */
export interface BenchNumberOption extends BenchValueOption {
  readonly type: "integer" | "number";
  readonly default?: number;
  readonly min?: number;
  readonly max?: number;
}

/** An option with a list of safe integers with commas between them. The two limits hold for each item. */
export interface BenchIntegersOption extends BenchValueOption {
  readonly type: "integers";
  readonly default?: readonly number[];
  readonly min?: number;
  readonly max?: number;
}

/** An option with no value. Its value is `true` when the command has it, and else `false`. */
export interface BenchFlagOption {
  readonly type: "flag";
  readonly text: string;
}

/** One option of a bench program. */
export type BenchOption = BenchTextOption | BenchTextsOption | BenchNumberOption | BenchIntegersOption | BenchFlagOption;

/** The words of a command that belong to no option, for example the folders of the records. */
export interface BenchWords {
  /** The word between `<` and `>` in the usage text. */
  readonly name: string;
  readonly text: string;
  /** The smallest count of the words. The default is 0. */
  readonly min?: number;
  /** The largest count of the words. Without it, there is no limit. */
  readonly max?: number;
}

/** The command line of a bench program, as data. */
export interface BenchProgram<Options extends Readonly<Record<string, BenchOption>> = Readonly<Record<string, BenchOption>>> {
  /** The start of the command for the usage text, for example `node src/bench.ts`. */
  readonly command: string;
  /** The options. The key is the name without the two dashes. */
  readonly options: Options;
  /** The words with no option. Without this field, such a word is a fault. */
  readonly words?: BenchWords;
}

/** The type of a text of an option: one of its choices, or each text. */
export type BenchChoice<Option> = Option extends { readonly choices: readonly (infer Choice)[] } ? Choice : string;

/** The type of the value that a command gives to an option. */
export type BenchGivenValue<Option extends BenchOption> = Option extends { readonly type: "flag" }
  ? boolean
  : Option extends { readonly type: "text" }
    ? BenchChoice<Option>
    : Option extends { readonly type: "texts" }
      ? readonly BenchChoice<Option>[]
      : Option extends { readonly type: "integers" }
        ? readonly number[]
        : number;

/** The type of the value of one option. It has `undefined` only when the option has no `required` and no default. */
export type BenchOptionValue<Option extends BenchOption> = Option extends { readonly type: "flag" } | { readonly required: true } | { readonly default: string | number | readonly unknown[] }
  ? BenchGivenValue<Option>
  : BenchGivenValue<Option> | undefined;

/** The read of a command line. */
export interface BenchOptionsRead<Options extends Readonly<Record<string, BenchOption>>> {
  /** The value of each option, under its name. */
  readonly values: { readonly [Name in keyof Options]: BenchOptionValue<Options[Name]> };
  /** The words that belong to no option, in their order. */
  readonly words: readonly string[];
}

/** One fault of a command line. */
export interface BenchOptionFault {
  /** The option with its two dashes, or the word that is not correct. */
  readonly at: string;
  /** The fault, as one sentence that names the option. */
  readonly text: string;
}

/** The faults of a command line. The message has each fault on its own line, and then the usage text. */
export class BenchOptionsError extends RangeError {
  /** Each fault of the command line. */
  readonly faults: readonly BenchOptionFault[];
  /** The usage text of the program: the command, and one line for each option. */
  readonly usage: string;

  constructor(faults: readonly BenchOptionFault[], usage: string) {
    super([...faults.map((fault) => fault.text), "", usage].join("\n"));
    this.name = "BenchOptionsError";
    this.faults = faults;
    this.usage = usage;
  }
}

type ValuedOption = Exclude<BenchOption, BenchFlagOption>;

const INTEGER = /^[+-]?\d+$/;
const NUMBER = /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i;
const NAME = /^[a-z\d][a-z\d-]*$/i;

/** This function gives the values that an option takes, for example "an integer of 1 or more". */
function ruleOf(option: ValuedOption): string {
  const many = option.type === "texts" || option.type === "integers";
  if (option.type === "text" || option.type === "texts") {
    if (option.choices !== undefined) return `${many ? "a list with commas of" : "one of"} ${option.choices.join(", ")}`;
    return many ? "a list of texts with commas" : "a text";
  }
  const noun = many ? "a list with commas of integers" : option.type === "integer" ? "an integer" : "a number";
  const { min, max } = option;
  if (min !== undefined && max !== undefined) return `${noun} from ${min} to ${max}`;
  if (min !== undefined) return `${noun} of ${min} or more`;
  return max === undefined ? noun : `${noun} of ${max} or less`;
}

/** This function tells if one value of an option, or one item of its list, is in the choices or in the range. */
function holds(option: ValuedOption, value: string | number): boolean {
  if (option.type === "text" || option.type === "texts") return option.choices === undefined || option.choices.includes(value as string);
  const n = value as number;
  return (option.type === "number" ? Number.isFinite(n) : Number.isSafeInteger(n)) && n >= (option.min ?? -Infinity) && n <= (option.max ?? Infinity);
}

/** This function reads one value, or one item of a list. A text that does not hold gives undefined. */
function itemOf(option: ValuedOption, text: string): string | number | undefined {
  if (option.type === "text" || option.type === "texts") return holds(option, text) ? text : undefined;
  if (!(option.type === "number" ? NUMBER : INTEGER).test(text)) return undefined;
  const value = Number(text) + 0; // The sum makes 0 of -0.
  return holds(option, value) ? value : undefined;
}

/** This function reads the text of an option. The error is the end of the fault, after the name of the option. */
function valueOf(option: ValuedOption, text: string): Result<unknown, string> {
  if (option.type !== "texts" && option.type !== "integers") {
    const value = itemOf(option, text);
    return value === undefined ? err(`is ${ruleOf(option)}, not ${JSON.stringify(text)}.`) : ok(value);
  }
  const items = text.split(",").map((item) => item.trim());
  const values = items.map((item) => (item === "" ? undefined : itemOf(option, item)));
  const bad = values.indexOf(undefined);
  return bad === -1 ? ok(values) : err(`is ${ruleOf(option)}, and its item ${bad + 1} is ${JSON.stringify(items[bad])}.`);
}

/** This function throws for a program that contradicts itself. Such a fault is in the code, not in the command. */
function checkProgram(program: BenchProgram): void {
  for (const [name, option] of Object.entries(program.options)) {
    const fail = (what: string): never => {
      throw new RangeError(`benchOptions: the option ${JSON.stringify(name)} ${what}.`);
    };
    if (!NAME.test(name)) fail("has a name that is not letters, digits and dashes");
    if (option.type === "flag" || option.default === undefined) continue;
    if (option.required === true) fail("is required, so it cannot have a default");
    const items: readonly (string | number)[] = typeof option.default === "object" ? option.default : [option.default];
    if (!items.every((item) => holds(option, item))) fail(`is ${ruleOf(option)}, and its default ${JSON.stringify(option.default)} is not`);
  }
}

/** This function gives the usage text of a program: the command, and one line for each option. */
function usageOf(program: BenchProgram): string {
  const rows: (readonly [string, string])[] = [];
  const parts: string[] = [];
  for (const [name, option] of Object.entries(program.options)) {
    if (option.type === "flag") {
      rows.push([`--${name}`, option.text]);
      parts.push(`[--${name}]`);
      continue;
    }
    const form = `--${name} <${option.placeholder ?? option.type}>`;
    const rule = option.type === "text" && option.choices === undefined ? "" : ` It is ${ruleOf(option)}.`;
    const fallback = option.default === undefined ? "" : ` The default is ${typeof option.default === "object" ? option.default.join(",") : option.default}.`;
    rows.push([form, `${option.text}${rule}${fallback}`]);
    parts.push(option.required === true ? form : `[${form}]`);
  }
  if (program.words !== undefined) {
    const { name, text, min = 0, max = Infinity } = program.words;
    const form = `<${name}>${max > 1 ? "..." : ""}`;
    rows.push([form, text]);
    parts.push(min > 0 ? form : `[${form}]`);
  }
  const width = Math.max(0, ...rows.map(([form]) => form.length));
  return [`Usage: ${[program.command, ...parts].join(" ")}`, ...rows.map(([form, text]) => `  ${form.padEnd(width)}  ${text}`)].join("\n");
}

/**
 * This function reads the options of a bench program.
 * - An option has the form `--name value` or `--name=value`. A value that starts with two dashes needs the second form.
 * - A name that the program does not have is a fault. An option with no value, or an option two times, is a fault too.
 * - The other faults are a missing option with `required`, a value that does not fit its type, and a word with no option.
 * - The result has all faults together, so one start of the program shows each of them.
 *
 * @param argv - The arguments after the name of the script: `process.argv.slice(2)`.
 * @param program - The options as data.
 * @returns The values and the words, or a `BenchOptionsError` with each fault and the usage text.
 * @throws RangeError when the program contradicts itself, for example with a default out of its range
 */
export function benchOptions<const Options extends Readonly<Record<string, BenchOption>>>(argv: readonly string[], program: BenchProgram<Options>): Result<BenchOptionsRead<Options>, BenchOptionsError> {
  checkProgram(program);
  const faults: BenchOptionFault[] = [];
  const fault = (at: string, text: string): void => void faults.push({ at, text });
  /** The texts of each option that the command names. An option with no value has an empty list, because it already has its fault. */
  const given = new Map<string, string[]>();
  const words: string[] = [];

  for (let i = 0; i < argv.length; i += 1) {
    const word = argv[i] as string;
    if (!word.startsWith("-") || word === "-") {
      words.push(word);
      continue;
    }
    const equals = word.indexOf("=");
    const flag = equals === -1 ? word : word.slice(0, equals);
    const name = flag.slice(2);
    const next = argv[i + 1];
    const option = flag.startsWith("--") && Object.hasOwn(program.options, name) ? program.options[name] : undefined;
    if (option === undefined) {
      fault(flag, `${flag} is not an option of this program.`);
      // The next word is probably the value of the wrong name, so it is not a second fault.
      if (equals === -1 && next !== undefined && !next.startsWith("-")) i += 1;
      continue;
    }
    const texts = given.get(name) ?? [];
    given.set(name, texts);
    if (option.type === "flag") {
      if (equals !== -1) fault(flag, `${flag} takes no value.`);
      texts.push("");
    } else if (equals !== -1) {
      texts.push(word.slice(equals + 1));
    } else if (next === undefined || next.startsWith("--")) {
      fault(flag, `${flag} has no value. For a value that starts with two dashes, write ${flag}=<value>.`);
    } else {
      texts.push(next);
      i += 1;
    }
  }

  const values = Object.entries(program.options).map(([name, option]): [string, unknown] => {
    const flag = `--${name}`;
    const texts = given.get(name);
    if (texts !== undefined && texts.length > 1) fault(flag, `${flag} is there ${texts.length} times. Give it one time.`);
    if (option.type === "flag") return [name, texts !== undefined];
    const text = texts?.[0];
    const empty = text !== undefined && text.trim() === "";
    if (text === undefined || (empty && option.emptyIsDefault === true)) {
      if (option.required === true && (texts === undefined || empty)) fault(flag, `${flag} is missing.`);
      return [name, option.default];
    }
    const value: Result<unknown, string> = empty ? err("has an empty value.") : valueOf(option, text);
    if (value.tag === "ok") return [name, value.value];
    fault(flag, `${flag} ${value.error}`);
    return [name, undefined];
  });

  if (program.words === undefined) {
    for (const word of words) fault(word, `The word ${JSON.stringify(word)} belongs to no option.`);
  } else {
    const { name, min = 0, max = Infinity } = program.words;
    const count = words.length < min ? min : words.length > max ? max : undefined;
    if (count !== undefined) fault(`<${name}>`, `Give ${count}${min === max ? "" : count === min ? " or more" : " or less"} of <${name}>, not ${words.length}.`);
  }
  if (faults.length > 0) return err(new BenchOptionsError(faults, usageOf(program)));
  return ok({ values: Object.fromEntries(values) as BenchOptionsRead<Options>["values"], words });
}
