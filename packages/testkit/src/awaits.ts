/**
 * The check that code waits for each property. From version 5 of `fast-check`, `fc.assert` gives a promise. A test that does
 * not wait for this promise passes before the property fails. The functions of this file read the source of the tests. They
 * follow each promise from the run of a property to the test function that the test runner waits for.
 *
 * The parser is `parseAst` of `vitest/node`, so this entry needs the package `vitest`.
 */

import { readFileSync } from "node:fs";
import { posix, relative } from "node:path";
import { findFiles } from "@mark1russell7/files";
import { isRecord } from "@mark1russell7/optional/read";
import { parseAst } from "vitest/node";

/** A place where the promise of a property is lost. */
export interface UnawaitedProperty {
  /** The path of the file, relative to the folder that the check reads, with `/`. */
  readonly file: string;
  /** The line of the lost promise, from 1. For a helper that runs a property, it is the line of the call of the helper. */
  readonly line: number;
  /** The text of the line, with no spaces at its ends. */
  readonly text: string;
}

/** The result of `unawaitedProperties`. */
export interface PropertyAwaits {
  /** The count of the files. A gate holds it above zero, because a check that reads no file finds nothing. */
  readonly files: number;
  /** The count of the calls that run a property. A gate holds it above zero for the same reason. */
  readonly calls: number;
  /** The lost promises, in the order of the files and the lines. */
  readonly lost: readonly UnawaitedProperty[];
}

/** The options of `unawaitedPropertiesOf`. */
export interface PropertyAwaitsOptions {
  /**
   * The functions that wait for the promise of their callback and give a promise, by their names in the code. Examples are
   * `withDatabase` and `t.test`. The check cannot see this from their calls, so it reports a callback of a function that is not here.
   */
  readonly waiters?: readonly string[] | undefined;
}

/** The options of `unawaitedProperties`. */
export interface PropertyAwaitsFolderOptions extends PropertyAwaitsOptions {
  /** The globs of the files. The default is each TypeScript and JavaScript file. */
  readonly include?: readonly string[] | undefined;
  /** The globs of the files that the check leaves out. The default is none. */
  readonly ignore?: readonly string[] | undefined;
}

interface AstNode {
  readonly type: string;
  readonly start: number;
  readonly [field: string]: unknown;
}

/** What an expression is, as far as this check must know it. */
type Value =
  /** A function that runs a property and gives a promise. */
  | { readonly kind: "run" }
  /** `property` or `asyncProperty`. They wait for the promise of the predicate, their last argument. */
  | { readonly kind: "property" }
  /** A function of the test runner, which waits for the promise of its callback. */
  | { readonly kind: "runner" }
  /** `test.step`, which waits for the promise of its callback and gives a promise. */
  | { readonly kind: "step" }
  | { readonly kind: "expect" }
  | { readonly kind: "module"; readonly from: string; readonly file: SourceFile | undefined }
  /** An object with its fields in the code. */
  | { readonly kind: "object"; readonly object: AstNode }
  /** A list with its elements in the code. */
  | { readonly kind: "list"; readonly list: AstNode }
  /** A part of a list, or a list in a different order, by the values of its elements. With `declaration`, it is the name of the part. */
  | { readonly kind: "part"; readonly values: readonly Value[]; readonly declaration?: AstNode }
  /** An element of a list. It is one of these values. With `declaration`, it is the name of the element. */
  | { readonly kind: "some"; readonly values: readonly Value[]; readonly declaration?: AstNode }
  /**
   * A name of the read files, by its declaration. With `runs`, it is a copy of a function that runs a property. With `object`
   * or `list`, it is the name of an object or of a list that is in the code.
   */
  | { readonly kind: "declared"; readonly declaration: AstNode; readonly runs?: boolean; readonly object?: AstNode; readonly list?: AstNode };

interface SourceFile {
  readonly path: string;
  readonly code: string;
  readonly nodes: readonly AstNode[];
  /** The exported names, each with its local expression or with the module that it comes from. */
  readonly exports: Map<string, { readonly local: AstNode } | { readonly from: string; readonly name: string }>;
  /** The modules of `export * from`. */
  readonly stars: string[];
}

/** A package of the read files, from its `package.json`. */
interface Package {
  readonly folder: string;
  readonly main: string;
  /** The field `exports`, or undefined. */
  readonly exports: unknown;
}

const EXTENSIONS = ["ts", "tsx", "mts", "cts", "js", "jsx", "mjs", "cjs"];
const SOURCES = [`**/*.{${EXTENSIONS.join(",")}}`];
const SKIPPED = ["node_modules", ".git", "build", "dist", "coverage", "reports"];
/** The functions of `fast-check` that run a property or an arbitrary, and that give a promise. */
const FAST_CHECK_RUNS = new Set(["assert", "sample", "statistics", "asyncModelRun", "scheduledModelRun"]);
const PROPERTIES = new Set(["property", "asyncProperty"]);
/** The functions of this package that run a property. A test compares this list with the sources. */
const TESTKIT_RUNS = new Set(["runModel", "runModelAsync", "checkRelations", "checkRelationsAsync"]);
/** The functions of the test runners that wait for the promise of their callback. */
const RUNNERS = new Set(["it", "test", "beforeAll", "beforeEach", "afterAll", "afterEach", "before", "after"]);
/** The functions that make a group of tests. As a member, for example `test.describe`, no runner waits for their callback. */
const GROUPS = new Set(["describe", "suite"]);
/** The runners that wait for the callback of `describe`. The run fails when its promise rejects. */
const GROUP_RUNNERS = new Set(["vitest", "node:test"]);
/** The methods of a list that give each element to the first parameter of their first argument. */
const LIST_METHODS = new Set(["every", "filter", "find", "findIndex", "findLast", "findLastIndex", "flatMap", "forEach", "map", "some"]);
/** The members of `it`, `test` and `describe` that take a list and give each row to the callback. */
const TABLES = new Set(["each", "for"]);
/** The member of `TABLES` that gives each element of a row to its own parameter, when the row is a list. */
const SPREAD_TABLE = "each";
/** The methods of a list that give a list with the same elements, or with some of them. */
const PART_METHODS = new Set(["filter", "slice", "toReversed", "toSorted"]);
/** The methods of a list that give one element. */
const ELEMENT_METHODS = new Set(["at", "find", "findLast"]);
/** These nodes give the value of the node in them. */
const TRANSPARENT = new Set(["ParenthesizedExpression", "TSAsExpression", "TSNonNullExpression", "TSSatisfiesExpression", "TSTypeAssertion", "TSInstantiationExpression", "ChainExpression"]);
const FUNCTIONS = new Set(["ArrowFunctionExpression", "FunctionExpression", "FunctionDeclaration"]);
const SCOPES = new Set([...FUNCTIONS, "Program", "BlockStatement", "ForStatement", "ForOfStatement", "ForInStatement", "CatchClause", "StaticBlock", "SwitchStatement"]);

const isNode = (value: unknown): value is AstNode => typeof value === "object" && value !== null && typeof (value as Partial<AstNode>).type === "string";
const nodeOf = (value: unknown): AstNode | undefined => (isNode(value) ? value : undefined);
const nodesOf = (value: unknown): readonly AstNode[] => (Array.isArray(value) ? value.filter(isNode) : []);

/** This function gives the name of an identifier, or the text of a string. An import can have a string as a name. */
function nameOf(value: unknown): string | undefined {
  const node = nodeOf(value);
  if (node?.type === "Identifier") return node["name"] as string;
  return node?.type === "Literal" && typeof node["value"] === "string" ? node["value"] : undefined;
}

/** This function gives the name of a member: `assert` for `fc.assert` and for `fc["assert"]`. */
function memberName(node: AstNode): string | undefined {
  const property = nodeOf(node["property"]);
  return node["computed"] === true && property?.type === "Identifier" ? undefined : nameOf(property);
}

/** This function gives a pattern with no default value. */
const patternTarget = (pattern: AstNode | undefined): AstNode | undefined => (pattern?.type === "AssignmentPattern" ? nodeOf(pattern["left"]) : pattern);

/** The elements of a list that a read takes, as the two arguments of `slice`. */
type Range = readonly [start: number, end: number];

/** A name of a pattern. It reads the field `key` of the value, or the element `at` of a list. With `rest`, it reads a part of a list. With none, the check does not know the part. */
interface PatternName {
  readonly id: AstNode;
  readonly key?: string | undefined;
  readonly at?: number | undefined;
  readonly rest?: Range | undefined;
}

/** This function gives the names that a pattern declares, each with the key that it reads from the value. */
function* namesOf(pattern: AstNode | undefined, key?: string): Generator<PatternName> {
  if (pattern?.type === "Identifier") yield { id: pattern, key };
  else if (pattern?.type === "AssignmentPattern") yield* namesOf(nodeOf(pattern["left"]), key);
  else if (pattern?.type === "RestElement") yield* namesOf(nodeOf(pattern["argument"]));
  else if (pattern?.type === "TSParameterProperty") yield* namesOf(nodeOf(pattern["parameter"]));
  else if (pattern?.type === "ArrayPattern") {
    // The list of the elements has a null for each hole, for example in `[, run]`
    for (const [at, element] of (pattern["elements"] as readonly unknown[]).entries()) {
      const target = patternTarget(nodeOf(element));
      const others = target?.type === "RestElement" ? nodeOf(target["argument"]) : undefined;
      if (target?.type === "Identifier") yield { id: target, at };
      else if (others?.type === "Identifier") yield { id: others, rest: [at, Infinity] };
      else for (const { id } of namesOf(target)) yield { id };
    }
  } else if (pattern?.type === "ObjectPattern") {
    for (const property of nodesOf(pattern["properties"])) {
      if (property.type === "RestElement") yield* namesOf(property);
      else {
        const value = nodeOf(property["value"]);
        const target = patternTarget(value);
        // A name in a pattern in this pattern reads a field of a field, and the check does not follow it
        if (target?.type !== "Identifier") for (const { id } of namesOf(target)) yield { id };
        else yield { id: target, key: property["computed"] === true ? undefined : nameOf(property["key"]) };
      }
    }
  }
}

/** This function gives the name of a field of an object, or undefined when the code calculates the name. */
const fieldName = (field: AstNode): string | undefined => (field["computed"] === true && nodeOf(field["key"])?.type === "Identifier" ? undefined : nameOf(field["key"]));

const isManifest = (path: string): boolean => posix.basename(path) === "package.json";

/**
 * This function gives the packages of the read files by their names. Two packages can have one name, for example when a test has a copy
 * of a package. Then the one that is nearest to the root is the package. No code can import a package whose file has no name or is not JSON.
 */
function packagesOf(sources: Readonly<Record<string, string>>): ReadonlyMap<string, Package> {
  const packages = new Map<string, Package>();
  const depth = (path: string): number => path.split("/").length;
  for (const path of Object.keys(sources).filter(isManifest).sort((a, b) => depth(a) - depth(b))) {
    let manifest: unknown;
    try {
      manifest = JSON.parse(sources[path]!);
    } catch {
      continue;
    }
    if (!isRecord(manifest) || typeof manifest["name"] !== "string" || packages.has(manifest["name"])) continue;
    const main = typeof manifest["main"] === "string" ? manifest["main"] : "index.js";
    packages.set(manifest["name"], { folder: posix.dirname(posix.normalize(path)), main, exports: manifest["exports"] ?? undefined });
  }
  return packages;
}

/** This function gives each path of a target of `exports`, for all the conditions. */
function targetsOf(target: unknown): readonly string[] {
  if (typeof target === "string") return [target];
  return typeof target === "object" && target !== null ? Object.values(target).flatMap(targetsOf) : [];
}

/** This function gives the paths of an entry of a package, relative to its folder. The entry is `.` or `./name`. */
function entryPaths({ main, exports }: Package, entry: string): readonly string[] {
  if (exports === undefined) return [entry === "." ? main : entry];
  const entries = isRecord(exports) && Object.keys(exports).some((key) => key.startsWith(".")) ? exports : { ".": exports };
  if (Object.hasOwn(entries, entry)) return targetsOf(entries[entry]);
  // The pattern with the longest text before its `*` wins, as in Node.js
  let best: { readonly head: string; readonly star: string; readonly target: unknown } | undefined;
  for (const [key, target] of Object.entries(entries)) {
    const [head, tail] = key.split("*") as [string, string | undefined];
    if (tail === undefined || entry.length < key.length || !entry.startsWith(head) || !entry.endsWith(tail)) continue;
    if (best === undefined || head.length > best.head.length) best = { head, star: entry.slice(head.length, entry.length - tail.length), target };
  }
  const { star, target } = best ?? { star: "", target: undefined };
  return targetsOf(target).map((path) => path.replaceAll("*", () => star));
}

/** This function gives an object, a list or its elements with no name. It gives undefined for each other value. */
function plainOf(value: Value | undefined): Value | undefined {
  if (value?.kind === "part" || value?.kind === "some") return { kind: value.kind, values: value.values };
  if (value?.kind !== "declared") return value?.kind === "object" || value?.kind === "list" ? value : undefined;
  const { object, list } = value;
  return object !== undefined ? { kind: "object", object } : list && { kind: "list", list };
}

/** This function gives the values that one value can be. Only an element of a list or a parameter can be more than one. */
const choicesOf = (value: Value | undefined): readonly Value[] => (value === undefined ? [] : value.kind === "some" ? value.values.flatMap(choicesOf) : [value]);

/** The names, the scopes and the modules of the read files. */
class Sources {
  readonly files: readonly SourceFile[];
  /** The fields of objects that a read member or a pattern found. */
  readonly found = new Set<AstNode>();
  /** The elements of lists that a loop or a method of a list read. */
  readonly elements = new Set<AstNode>();
  readonly #packages: ReadonlyMap<string, Package>;
  readonly #byPath: ReadonlyMap<string, SourceFile>;
  readonly #parents = new Map<AstNode, AstNode>();
  readonly #fileOf = new Map<AstNode, SourceFile>();
  readonly #scopes = new Map<AstNode, Map<string, AstNode>>();
  readonly #declarations = new Set<AstNode>();
  /** The declarations that have a value: a variable, or an import. */
  readonly #values = new Map<AstNode, () => Value | undefined>();
  readonly #known = new Map<AstNode, Value | undefined>();
  /** The calls of each function that a read file has. They give the lists of its parameters. */
  #calls: ReadonlyMap<AstNode, readonly AstNode[]> = new Map();

  constructor(sources: Readonly<Record<string, string>>) {
    this.#packages = packagesOf(sources);
    this.files = Object.entries(sources).flatMap(([path, code]) => (isManifest(path) ? [] : [this.#read(posix.normalize(path), code)]));
    this.#byPath = new Map(this.files.map((file) => [file.path, file]));
    this.#calls = this.#callsOf();
    // The values of this first read do not have the lists of the parameters
    this.#known.clear();
  }

  /** This function finds the calls of each function. It does not find a call through a parameter, because it does not know the calls yet. */
  #callsOf(): ReadonlyMap<AstNode, readonly AstNode[]> {
    const calls = new Map<AstNode, AstNode[]>();
    for (const call of this.files.flatMap(({ nodes }) => nodes)) {
      if (call.type !== "CallExpression") continue;
      for (const called of new Set(choicesOf(this.valueOf(nodeOf(call["callee"]))).map((value) => this.functionOf(value)))) {
        if (called === undefined) continue;
        const known = calls.get(called);
        if (known === undefined) calls.set(called, [call]);
        else known.push(call);
      }
    }
    return calls;
  }

  parent(node: AstNode): AstNode | undefined {
    return this.#parents.get(node);
  }

  file(node: AstNode): SourceFile {
    return this.#fileOf.get(node)!;
  }

  /** This function gives the function around a node. */
  around(node: AstNode): AstNode | undefined {
    let at = this.parent(node);
    while (at !== undefined && !FUNCTIONS.has(at.type)) at = this.parent(at);
    return at;
  }

  #read(path: string, code: string): SourceFile {
    const nodes: AstNode[] = [];
    const file: SourceFile = { path, code, nodes, exports: new Map(), stars: [] };
    const visit = (node: AstNode, parent: AstNode | undefined, scope: AstNode): void => {
      nodes.push(node);
      this.#fileOf.set(node, file);
      if (parent !== undefined) this.#parents.set(node, parent);
      this.#declare(node, scope, file);
      const inner = SCOPES.has(node.type) ? node : scope;
      for (const child of Object.values(node).flat()) if (isNode(child)) visit(child, node, inner);
    };
    try {
      const root = parseAst(code, { lang: /\.[cm]?js$/.test(path) ? "jsx" : path.endsWith("x") ? "tsx" : "ts" }) as unknown as AstNode;
      visit(root, undefined, root);
    } catch (error) {
      throw new Error(`The check of the awaits cannot read ${path}.`, { cause: error });
    }
    return file;
  }

  #name(scope: AstNode, id: AstNode | undefined, value?: () => Value | undefined): void {
    const name = nameOf(id);
    if (id === undefined || name === undefined) return;
    const names = this.#scopes.get(scope) ?? new Map<string, AstNode>();
    this.#scopes.set(scope, names.set(name, id));
    this.#declarations.add(id);
    if (value !== undefined) this.#values.set(id, value);
  }

  /** This function gives the value of one name of a pattern, from the value of the whole pattern. */
  #part(value: Value | undefined, pattern: AstNode | undefined, { id, key, at, rest }: PatternName): Value | undefined {
    if (id === pattern) return value;
    if (at !== undefined) return this.#element(value, [at, at + 1]);
    if (rest !== undefined) return { kind: "part", values: this.#elements(value, rest) };
    return key === undefined ? undefined : this.#member(value, key);
  }

  /** This function records each name of a pattern, with the value of the whole pattern. */
  #names(scope: AstNode, pattern: AstNode | undefined, value: () => Value | undefined): void {
    for (const name of namesOf(pattern)) this.#name(scope, name.id, () => this.#part(value(), pattern, name));
  }

  /** This function gives the value of a parameter: its argument in each call of the function, and its default. */
  #passed(holder: AstNode, index: number, parameter: AstNode, name: PatternName): Value | undefined {
    if (parameter.type === "RestElement") return undefined;
    const given = (this.#calls.get(holder) ?? []).map((call) => {
      const head = nodesOf(call["arguments"]).slice(0, index + 1);
      // A spread moves the arguments after it
      return head.some(({ type }) => type === "SpreadElement") ? undefined : head[index];
    });
    const sources = parameter.type === "AssignmentPattern" ? [...given, nodeOf(parameter["right"])] : given;
    // Two calls can give one list, so the key of a value is its code
    const values = new Map<unknown, Value>();
    for (const value of sources.flatMap((source) => choicesOf(this.#part(this.valueOf(source), patternTarget(parameter), name)))) {
      const plain = plainOf(value);
      if (plain?.kind === "list") values.set(plain.list, plain);
      else if (plain?.kind === "object") values.set(plain.object, plain);
      else if (plain?.kind === "part") values.set(plain.values, plain);
      else if (this.functionOf(value) !== undefined) values.set(this.functionOf(value), value);
    }
    return values.size === 0 ? undefined : { kind: "some", values: [...values.values()] };
  }

  /** This function gives the value of a variable of `for (const row of rows)`. */
  #looped(declarator: AstNode): Value | undefined {
    const declaration = this.parent(declarator)!;
    const loop = this.parent(declaration);
    return loop?.type === "ForOfStatement" && loop["left"] === declaration ? this.#element(this.valueOf(nodeOf(loop["right"]))) : undefined;
  }

  /** This function gives the value of a parameter of a callback of a list, for example of `rows.map((row) => f(row))` or `it.each(rows)`. */
  #given(callback: AstNode, index: number): Value | undefined {
    const call = this.parent(callback);
    if (call?.type !== "CallExpression") return undefined;
    const callee = nodeOf(call["callee"]);
    const table = callee?.type === "CallExpression" ? nodeOf(callee["callee"]) : undefined;
    const member = table?.type === "MemberExpression" ? (memberName(table) ?? "") : "";
    if (TABLES.has(member)) {
      const rows = this.valueOf(nodesOf(callee!["arguments"])[0]);
      if (member === SPREAD_TABLE) return this.#spread(rows, index);
      return index === 0 ? this.#element(rows) : undefined;
    }
    if (index > 0 || nodesOf(call["arguments"])[0] !== callback) return undefined;
    return callee?.type === "MemberExpression" && LIST_METHODS.has(memberName(callee) ?? "") ? this.#element(this.valueOf(nodeOf(callee["object"]))) : undefined;
  }

  /** This function gives the value of a parameter of `it.each(rows)`. A row that is a list gives one element to each parameter. */
  #spread(rows: Value | undefined, index: number): Value | undefined {
    const values = this.#elements(rows).flatMap(choicesOf).flatMap((row) => {
      if (plainOf(row)?.kind === "list" || row.kind === "part") return this.#elements(row, [index, index + 1]);
      return index === 0 ? [row] : [];
    });
    return values.length === 0 ? undefined : { kind: "some", values };
  }

  /** This function gives the value of an element of a list. */
  #element(value: Value | undefined, range?: Range): Value | undefined {
    const values = this.#elements(value, range);
    return values.length === 0 ? undefined : { kind: "some", values };
  }

  /** This function gives the value of a read by an index. A number names one element, when no spread can move it. */
  #indexed(value: Value | undefined, index: AstNode | undefined): Value | undefined {
    const at = index?.type === "Literal" && typeof index["value"] === "number" ? index["value"] : undefined;
    return this.#element(value, at === undefined ? undefined : [at, at + 1]);
  }

  /** This function gives the values of the elements of a list that the check knows. A list that holds itself ends here. */
  #elements(value: Value | undefined, range?: Range, seen: readonly AstNode[] = []): readonly Value[] {
    if (value?.kind === "part") return value.values;
    if (value?.kind === "some") return value.values.flatMap((each) => this.#elements(each, range, seen));
    const list = value?.kind === "list" || value?.kind === "declared" ? value.list : undefined;
    if (list === undefined || seen.includes(list)) return [];
    const elements = nodesOf(list["elements"]);
    const read = range === undefined || elements.some(({ type }) => type === "SpreadElement") ? elements : elements.slice(...range);
    return read.flatMap((element) => {
      if (element.type === "SpreadElement") return this.#elements(this.valueOf(nodeOf(element["argument"])), undefined, [...seen, list]);
      let inner = element;
      while (TRANSPARENT.has(inner.type)) inner = nodeOf(inner["expression"])!;
      this.elements.add(inner);
      return this.valueOf(element) ?? [];
    });
  }

  /** This function records the names that a node declares, and the names that it exports. */
  #declare(node: AstNode, scope: AstNode, file: SourceFile): void {
    const from = nameOf(node["source"]);
    if (node.type === "ImportDeclaration" && from !== undefined) {
      for (const specifier of nodesOf(node["specifiers"])) {
        const imported = specifier.type === "ImportDefaultSpecifier" ? "default" : (nameOf(specifier["imported"]) ?? "*");
        this.#name(scope, nodeOf(specifier["local"]), () => this.#member(this.#module(file, from), imported));
      }
    } else if (node.type === "VariableDeclarator") {
      const init = nodeOf(node["init"]);
      this.#names(scope, nodeOf(node["id"]), () => (init === undefined ? this.#looped(node) : this.valueOf(init)));
    } else if (FUNCTIONS.has(node.type)) {
      this.#name(node.type === "FunctionDeclaration" ? scope : node, nodeOf(node["id"]));
      for (const [index, parameter] of nodesOf(node["params"]).entries()) {
        for (const name of namesOf(parameter)) {
          if (name.key === "expect") this.#name(node, name.id, () => ({ kind: "expect" }));
          else this.#name(node, name.id, () => this.#part(this.#given(node, index), patternTarget(parameter), name) ?? this.#passed(node, index, parameter, name));
        }
      }
    } else if (node.type === "ClassDeclaration") this.#name(scope, nodeOf(node["id"]));
    else if (node.type === "CatchClause") for (const { id } of namesOf(nodeOf(node["param"]))) this.#name(node, id);
    else if (node.type === "ExportAllDeclaration" && from !== undefined) {
      const name = nameOf(node["exported"]);
      if (name === undefined) file.stars.push(from);
      else file.exports.set(name, { from, name: "*" });
    } else if (node.type === "ExportNamedDeclaration") {
      for (const specifier of nodesOf(node["specifiers"])) {
        const local = nodeOf(specifier["local"])!;
        file.exports.set(nameOf(specifier["exported"])!, from === undefined ? { local } : { from, name: nameOf(local)! });
      }
      const declaration = nodeOf(node["declaration"]);
      const variables = nodesOf(declaration?.["declarations"]).flatMap((each) => [...namesOf(nodeOf(each["id"]))].map(({ id }) => id));
      for (const id of [nodeOf(declaration?.["id"]), ...variables]) if (id?.type === "Identifier") file.exports.set(nameOf(id)!, { local: id });
    } else if (node.type === "ExportDefaultDeclaration") file.exports.set("default", { local: nodeOf(node["declaration"])! });
  }

  /** This function gives the module of an import. A relative path and the name of a package can name a file that the check read. */
  #module(file: SourceFile, from: string): Value {
    const paths = from.startsWith(".") ? [posix.join(posix.dirname(file.path), from)] : this.#packagePaths(from);
    return { kind: "module", from, file: paths.map((path) => this.#fileAt(path)).find((each) => each !== undefined) };
  }

  /** This function gives the file of a path. The path can have no extension, or the extension of the compiled file. */
  #fileAt(path: string): SourceFile | undefined {
    const stem = path.replace(/\.[cm]?jsx?$/, "");
    const paths = [path, ...EXTENSIONS.flatMap((end) => [`${stem}.${end}`, `${path}.${end}`, `${path}/index.${end}`])];
    return paths.map((each) => this.#byPath.get(each)).find((each) => each !== undefined);
  }

  /** This function gives the paths of an import by the name of a package. The check reads no build, so it looks in `src` for an entry of the build. */
  #packagePaths(from: string): readonly string[] {
    const name = from.split("/", from.startsWith("@") ? 2 : 1).join("/");
    const found = this.#packages.get(name);
    if (found === undefined) return [];
    return entryPaths(found, `.${from.slice(name.length)}`).flatMap((path) => [path, path.replace(/^(?:\.\/)?(?:build|dist)\//, "src/")].map((each) => posix.join(found.folder, each)));
  }

  /** This function gives the value of a field of an object. The last field with the name wins, as it does at run time. */
  #field(object: AstNode, name: string): Value | undefined {
    for (const field of nodesOf(object["properties"]).toReversed()) {
      if (field.type === "SpreadElement") {
        const spread = this.valueOf(nodeOf(field["argument"]));
        const value = spread?.kind === "object" || spread?.kind === "declared" ? spread.object && this.#field(spread.object, name) : undefined;
        if (value !== undefined) return value;
      } else if (fieldName(field) === name) {
        // The value of a getter is the result of its function
        if (field["kind"] !== "init") return undefined;
        this.found.add(field);
        return this.valueOf(nodeOf(field["value"]));
      }
    }
    return undefined;
  }

  /** This function gives the value of a member of a module, of an object, or of a function of the test runner. */
  #member(value: Value | undefined, name: string, seen: readonly SourceFile[] = []): Value | undefined {
    if (value?.kind === "some") {
      const values = value.values.flatMap((each) => this.#member(each, name, seen) ?? []);
      return values.length === 0 ? undefined : { kind: "some", values };
    }
    const object = value?.kind === "object" || value?.kind === "declared" ? value.object : undefined;
    const field = object === undefined ? undefined : this.#field(object, name);
    if (field !== undefined) return field;
    if (value?.kind === "runner") return GROUPS.has(name) ? undefined : name === "step" ? { kind: "step" } : value;
    // The context of a test has its own `expect`, for example `t.expect`
    if (value?.kind === "declared" && name === "expect") return { kind: "expect" };
    if (value?.kind !== "module") return undefined;
    if (name === "*") return value;
    if (value.from === "fast-check") {
      if (name === "default") return value;
      return FAST_CHECK_RUNS.has(name) ? { kind: "run" } : PROPERTIES.has(name) ? { kind: "property" } : undefined;
    }
    const { file } = value;
    // A package can give the functions of the test runner under their own names
    const named: Value | undefined = name === "expect" ? { kind: "expect" } : RUNNERS.has(name) || (GROUP_RUNNERS.has(value.from) && GROUPS.has(name)) ? { kind: "runner" } : undefined;
    if (named !== undefined && !value.from.startsWith(".")) return named;
    if (file !== undefined) {
      if (seen.includes(file)) return undefined;
      const found = file.exports.get(name);
      if (found !== undefined && "local" in found) {
        const local = this.valueOf(found.local);
        return local?.kind === "declared" && TESTKIT_RUNS.has(name) ? { ...local, runs: true } : local;
      }
      const others = found === undefined ? file.stars.map((from) => ({ from, name })) : [found];
      return others.map((each) => this.#member(this.#module(file, each.from), each.name, [...seen, file])).find((each) => each !== undefined);
    }
    return TESTKIT_RUNS.has(name) ? { kind: "run" } : named;
  }

  /** This function gives the value of an expression. */
  valueOf(node: AstNode | undefined): Value | undefined {
    if (node === undefined) return undefined;
    if (this.#known.has(node)) return this.#known.get(node);
    // A name that has itself as its value ends here
    this.#known.set(node, undefined);
    const value = this.#compute(node);
    this.#known.set(node, value);
    return value;
  }

  #compute(node: AstNode): Value | undefined {
    if (node.type === "Identifier") {
      const declaration = this.#declarations.has(node) ? node : this.#declarationOf(node);
      if (declaration !== undefined) {
        const value = this.#values.get(declaration)?.() ?? { kind: "declared", declaration };
        if (value.kind === "some" || value.kind === "part") return { declaration, ...value };
        if (value.kind === "object") return { kind: "declared", declaration, object: value.object };
        return value.kind === "list" ? { kind: "declared", declaration, list: value.list } : value;
      }
      const name = nameOf(node)!;
      return name === "expect" ? { kind: "expect" } : RUNNERS.has(name) ? { kind: "runner" } : undefined;
    }
    if (FUNCTIONS.has(node.type)) return { kind: "declared", declaration: nodeOf(node["id"]) ?? node };
    if (node.type === "ObjectExpression") return { kind: "object", object: node };
    if (node.type === "ArrayExpression") return { kind: "list", list: node };
    if (TRANSPARENT.has(node.type)) return this.valueOf(nodeOf(node["expression"]));
    if (node.type === "ConditionalExpression") {
      const [value, other] = [this.valueOf(nodeOf(node["consequent"])), this.valueOf(nodeOf(node["alternate"]))];
      // The elements of two lists are the elements of each one
      const others = this.#elements(other);
      return others.length > 0 ? { kind: "part", values: [...this.#elements(value), ...others] } : (value ?? other);
    }
    if (node.type === "MemberExpression") {
      const value = this.valueOf(nodeOf(node["object"]));
      return (node["computed"] === true ? this.#indexed(value, nodeOf(node["property"])) : undefined) ?? this.#member(value, memberName(node) ?? "");
    }
    // `it.each(rows)` and `test.extend(fixtures)` give a function of the test runner
    if (node.type === "CallExpression" || node.type === "TaggedTemplateExpression") {
      const callee = nodeOf(node["callee"] ?? node["tag"]);
      const method = callee?.type === "MemberExpression" ? (memberName(callee) ?? "") : "";
      if (PART_METHODS.has(method) || ELEMENT_METHODS.has(method)) {
        const list = this.valueOf(nodeOf(callee!["object"]));
        const element = method === "at" ? this.#indexed(list, nodesOf(node["arguments"])[0]) : this.#element(list);
        if (element !== undefined) return PART_METHODS.has(method) ? { kind: "part", values: this.#elements(list) } : element;
      }
      const value = this.valueOf(callee);
      // Each element of `rows.map(f)` is a result of `f`
      const made = method === "map" && this.functionOf(value) === undefined ? this.#resultOf(this.valueOf(nodesOf(node["arguments"])[0])) : undefined;
      if (made !== undefined) return { kind: "part", values: [made] };
      return value?.kind === "runner" ? value : this.#resultOf(value);
    }
    const loaded = node.type === "AwaitExpression" ? nodeOf(node["argument"]) : undefined;
    const from = loaded?.type === "ImportExpression" ? nameOf(loaded["source"]) : undefined;
    return from === undefined ? undefined : this.#module(this.file(node), from);
  }

  /** This function gives the function of a declared value, when a read file has it. */
  functionOf(value: Value | undefined): AstNode | undefined {
    if (value?.kind !== "declared") return undefined;
    const { declaration } = value;
    if (FUNCTIONS.has(declaration.type)) return declaration;
    // The parent of a parameter is a function too, but the parameter has no code to read
    const parent = this.parent(declaration);
    return parent !== undefined && FUNCTIONS.has(parent.type) && parent["id"] === declaration ? parent : undefined;
  }

  /** This function gives the object or the list that a call gives. It reads a short function, or the last statement of a block. */
  #resultOf(value: Value | undefined): Value | undefined {
    const called = this.functionOf(value);
    if (called === undefined || called["async"] === true || called["generator"] === true) return undefined;
    const body = nodeOf(called["body"]);
    const last = body?.type === "BlockStatement" ? nodesOf(body["body"]).at(-1) : undefined;
    const result = this.valueOf(body?.type === "BlockStatement" ? (last?.type === "ReturnStatement" ? nodeOf(last["argument"]) : undefined) : body);
    return plainOf(result);
  }

  #declarationOf(id: AstNode): AstNode | undefined {
    const name = nameOf(id)!;
    for (let at = this.parent(id); at !== undefined; at = this.parent(at)) {
      const found = this.#scopes.get(at)?.get(name);
      if (found !== undefined) return found;
    }
    return undefined;
  }

  /** This function tells if a node reads a value. A declaration, a key, a type and an export do not read one. */
  reads(node: AstNode): boolean {
    const parent = this.parent(node);
    if (parent === undefined || node.type === "MemberExpression") return parent !== undefined;
    // The element of `rows.at(0)` has no name of its own
    if (node.type === "CallExpression") return this.valueOf(node)?.kind === "some";
    if (node.type !== "Identifier" || this.#declarations.has(node)) return false;
    if (/^(?:Import|Export)/.test(parent.type) || (parent.type.startsWith("TS") && !TRANSPARENT.has(parent.type))) return false;
    if (parent["computed"] === true) return true;
    return parent["property"] !== node && parent["key"] !== node && parent["label"] !== node;
  }
}

/** This function gives each declaration that a value names: its own name, and the names of the values that it can be. */
function declarationsOf(value: Value | undefined): ReadonlySet<AstNode> {
  const own = (value?.kind === "some" || value?.kind === "part") && value.declaration !== undefined ? [value.declaration] : [];
  return new Set([...own, ...choicesOf(value).flatMap((each) => (each.kind === "declared" ? each.declaration : []))]);
}

/** This function tells if an expression is no value: nothing, `undefined`, `null` or `void 0`. */
function isNothing(node: AstNode | undefined): boolean {
  if (node === undefined || (node.type === "Identifier" && nameOf(node) === "undefined")) return true;
  return (node.type === "Literal" && node["value"] === null && node["raw"] === "null") || (node.type === "UnaryExpression" && node["operator"] === "void" && nodeOf(node["argument"])?.type === "Literal");
}

/** The text of a called function, for example `t.test`. */
function calledName(callee: AstNode | undefined): string {
  if (callee?.type !== "MemberExpression") return nameOf(callee) ?? "";
  return `${calledName(nodeOf(callee["object"]))}.${memberName(callee) ?? ""}`;
}

/** The walk of a promise from the run of a property to the function that waits for it. Each method gives the places of the loss. */
class Follower {
  readonly #sources: Sources;
  readonly #waiters: ReadonlySet<string>;
  /** The nodes that read each declared name, in each file. */
  readonly #readers = new Map<AstNode, AstNode[]>();
  readonly #functions = new Map<AstNode, readonly AstNode[]>();
  readonly #variables = new Set<AstNode>();

  constructor(sources: Sources, waiters: readonly string[]) {
    this.#sources = sources;
    this.#waiters = new Set(waiters);
    for (const node of sources.files.flatMap(({ nodes }) => nodes)) {
      for (const declaration of sources.reads(node) ? declarationsOf(sources.valueOf(node)) : []) {
        const readers = this.#readers.get(declaration);
        if (readers === undefined) this.#readers.set(declaration, [node]);
        else readers.push(node);
      }
    }
  }

  /** This function follows the promise of a node. With `list`, the node is a list of promises. */
  promise(node: AstNode, list = false): readonly AstNode[] {
    const parent = this.#sources.parent(node);
    if (parent === undefined) return [node];
    if (TRANSPARENT.has(parent.type)) return this.promise(parent, list);
    if (parent.type === "ConditionalExpression") return parent["test"] === node ? [node] : this.promise(parent, list);
    // The value of `a && promise` is the promise. The value of `promise && a` is not.
    if (parent.type === "LogicalExpression") return parent["left"] === node && parent["operator"] === "&&" ? [node] : this.promise(parent, list);
    if (parent.type === "ArrayExpression") return this.promise(parent, true);
    if (parent.type === "SpreadElement" && list && this.#sources.parent(parent)?.type === "ArrayExpression") return this.promise(parent, true);
    if (parent.type === "VariableDeclarator") return this.#variable(nodeOf(parent["id"]), node, list);
    if (parent.type === "CallExpression" && parent["callee"] !== node) return this.#argument(parent, node, list);
    if (list) return [node];
    if (parent.type === "MemberExpression" && parent["object"] === node) return this.#step(parent, node);
    if (parent.type === "ArrowFunctionExpression") return parent["body"] === node ? this.#result(parent) : [node];
    if (parent.type !== "AwaitExpression" && parent.type !== "ReturnStatement") return [node];
    if (parent.type === "AwaitExpression" && this.#swallowed(parent)) return [node];
    // An await with no function around it is at the top level of a module, and the import waits for it
    const holder = this.#sources.around(parent);
    return holder === undefined ? [] : this.#result(holder);
  }

  /** This function tells if an await is in a `try` with an empty `catch`, which drops the failure of the property. */
  #swallowed(node: AstNode): boolean {
    let at = node;
    for (let next = this.#sources.parent(at); next !== undefined && !FUNCTIONS.has(next.type); next = this.#sources.parent(at)) {
      const handler = next.type === "TryStatement" && next["block"] === at ? nodeOf(next["handler"]) : undefined;
      if (handler !== undefined) return nodesOf(nodeOf(handler["body"])?.["body"]).length === 0;
      at = next;
    }
    return false;
  }

  /**
   * This function follows `then` and `finally`. A `catch` takes the failure. The second function of `then` takes it too, so the check
   * follows this form only when the code of that function can read the failure. The same rule holds for the `catch` of a `try`.
   */
  #step(member: AstNode, node: AstNode): readonly AstNode[] {
    const call = this.#sources.parent(member);
    if (call?.type !== "CallExpression" || call["callee"] !== member) return [node];
    const [first, second, ...others] = nodesOf(call["arguments"]);
    if (first === undefined || others.length > 0) return [node];
    const name = memberName(member);
    const follows = second === undefined ? name === "then" || name === "finally" : name === "then" && !this.#drops(second);
    return follows ? this.promise(call) : [node];
  }

  /** This function tells if the second argument of `then` drops the failure. It does when its function does nothing, or when no read file has it. */
  #drops(argument: AstNode): boolean {
    if (isNothing(argument)) return false;
    const body = nodeOf(this.#sources.functionOf(this.#sources.valueOf(argument))?.["body"]);
    if (body === undefined) return true;
    if (body.type !== "BlockStatement") return isNothing(body);
    return nodesOf(body["body"]).every((statement) => statement.type === "ReturnStatement" && isNothing(nodeOf(statement["argument"])));
  }

  /** This function follows a promise in a variable. One reader of the variable must wait for it. */
  #variable(id: AstNode | undefined, node: AstNode, list: boolean): readonly AstNode[] {
    if (id?.type !== "Identifier" || this.#variables.has(id)) return [node];
    this.#variables.add(id);
    const safe = (this.#readers.get(id) ?? []).some((reader) => this.promise(reader, list).length === 0);
    this.#variables.delete(id);
    return safe ? [] : [node];
  }

  /** This function follows a promise, or a list of promises, that is an argument of a call. */
  #argument(call: AstNode, node: AstNode, list: boolean): readonly AstNode[] {
    const callee = nodeOf(call["callee"])!;
    if (list) return calledName(callee) === "Promise.all" ? this.promise(call) : [node];
    if (callee.type === "MemberExpression" && memberName(callee) === "push") {
      const target = this.#sources.valueOf(nodeOf(callee["object"]));
      return this.#variable(target?.kind === "declared" || target?.kind === "some" || target?.kind === "part" ? target.declaration : undefined, node, true);
    }
    return this.#expect(call, node);
  }

  /** This function follows `expect(promise).rejects.toThrow()`, which gives a promise with the result of its argument. */
  #expect(call: AstNode, node: AstNode): readonly AstNode[] {
    const callee = nodeOf(call["callee"])!;
    const soft = callee.type === "MemberExpression" && memberName(callee) === "soft" ? nodeOf(callee["object"]) : callee;
    if (this.#sources.valueOf(soft)?.kind !== "expect") return [node];
    let settles = false;
    let top = call;
    for (let next = this.#sources.parent(top); next !== undefined; next = this.#sources.parent(top)) {
      if (next.type === "MemberExpression" && next["object"] === top) settles ||= ["rejects", "resolves"].includes(memberName(next) ?? "");
      else if (next.type !== "CallExpression" || next["callee"] !== top) break;
      top = next;
    }
    return settles ? this.promise(top) : [node];
  }

  /** This function follows the promise of a function that is an argument of a call. */
  callback(call: AstNode, callback: AstNode): readonly AstNode[] {
    const callee = nodeOf(call["callee"])!;
    if (callee === callback) return this.promise(call);
    const kind = this.#sources.valueOf(callee)?.kind;
    if (kind === "runner" || (kind === "property" && nodesOf(call["arguments"]).at(-1) === callback)) return [];
    const name = calledName(callee);
    if (kind === "step" || this.#waiters.has(name)) return this.promise(call);
    if (name === "Array.from" || (callee.type === "MemberExpression" && ["map", "flatMap"].includes(memberName(callee) ?? ""))) return this.promise(call, true);
    return this.#expect(call, callback);
  }

  /** This function follows the promise that a function gives to each of its callers. */
  #result(holder: AstNode): readonly AstNode[] {
    const known = this.#functions.get(holder);
    if (known !== undefined) return known;
    // A function that calls itself ends here
    this.#functions.set(holder, []);
    const lost = this.#callers(holder);
    this.#functions.set(holder, lost);
    return lost;
  }

  /** This function gives the node with the types and the parentheses around it. */
  #outer(node: AstNode): AstNode {
    let top = node;
    for (let parent = this.#sources.parent(top); parent !== undefined && TRANSPARENT.has(parent.type); parent = this.#sources.parent(top)) top = parent;
    return top;
  }

  /** This function tells if the code only reads the name or the type of a function, or compares or tests it. */
  #looksAt(user: AstNode, use: AstNode): boolean {
    if (user.type === "MemberExpression") return user["object"] === use && ["length", "name"].includes(memberName(user) ?? "");
    if (user.type === "IfStatement" || user.type === "ConditionalExpression") return user["test"] === use;
    if (user.type === "LogicalExpression") return user["operator"] === "&&" && user["left"] === use;
    return user.type === "BinaryExpression" || (user.type === "UnaryExpression" && user["operator"] === "typeof");
  }

  #callers(holder: AstNode): readonly AstNode[] {
    const top = this.#outer(holder);
    const parent = this.#sources.parent(top);
    if (parent?.type === "CallExpression") return this.callback(parent, top);
    // A new name of the function, and an object or a list with it, are no calls. Their own readers are in the list.
    const readers = (this.#readers.get(nodeOf(holder["id"]) ?? holder) ?? []).filter((use) => !this.#sources.elements.has(use));
    const uses = readers.map((use) => this.#outer(use)).filter((use) => {
      const user = this.#sources.parent(use)!;
      return user.type !== "VariableDeclarator" && !this.#sources.found.has(user) && !this.#looksAt(user, use);
    });
    // No read code calls this function, or the check does not find its callers, for example the callers of a member of a class
    if (uses.length === 0) return [holder];
    return uses.flatMap((use) => {
      const user = this.#sources.parent(use)!;
      if (user.type !== "CallExpression") return [use];
      return user["callee"] === use ? this.promise(user) : this.callback(user, use);
    });
  }
}

/**
 * This function finds the properties that no code waits for in the sources of a record. The keys are paths with `/`, and an
 * import with a relative path finds its file in the record. A key that ends with
 * `package.json` is a package of the record, and an import with the name of this package finds its file too.
 */
export function unawaitedPropertiesOf(sources: Readonly<Record<string, string>>, options: PropertyAwaitsOptions = {}): PropertyAwaits {
  const read = new Sources(sources);
  const follower = new Follower(read, options.waiters ?? []);
  const runs = (node: AstNode | undefined): boolean => choicesOf(read.valueOf(node)).some((value) => value.kind === "run" || (value.kind === "declared" && value.runs === true));
  const lost = new Map<string, UnawaitedProperty>();
  let calls = 0;
  for (const node of read.files.flatMap(({ nodes }) => nodes)) {
    const parent = read.parent(node);
    let places: readonly AstNode[];
    if (node.type === "CallExpression" && runs(nodeOf(node["callee"]))) places = follower.promise(node);
    // A call that takes the function itself, for example `properties.map(fc.assert)`
    else if (parent?.type === "CallExpression" && parent["callee"] !== node && read.reads(node) && runs(node)) places = follower.callback(parent, node);
    else continue;
    calls += 1;
    for (const place of places) {
      const { path, code } = read.file(place);
      const line = code.slice(0, place.start).split("\n").length;
      lost.set(`${path}:${String(line)}`, { file: path, line, text: code.split("\n")[line - 1]!.trim() });
    }
  }
  const order = (a: UnawaitedProperty, b: UnawaitedProperty): number => (a.file === b.file ? a.line - b.line : a.file < b.file ? -1 : 1);
  return { files: read.files.length, calls, lost: [...lost.values()].sort(order) };
}

/**
 * This function reads the files of a folder and finds the properties that no code waits for. A test of a repository uses it with
 * the folder of its packages. It does not enter `node_modules`, `build`, `dist`, `coverage`, `reports` and the folders with a dot.
 */
export function unawaitedProperties(folder: string, options: PropertyAwaitsFolderOptions = {}): PropertyAwaits {
  // The files of the packages give the file of an import by the name of a package
  const files = findFiles({ root: folder, include: [...(options.include ?? SOURCES), "**/package.json"], ignore: options.ignore, skip: SKIPPED, dot: false });
  return unawaitedPropertiesOf(Object.fromEntries(files.map((file) => [relative(folder, file).replaceAll("\\", "/"), readFileSync(file, "utf8")])), options);
}
