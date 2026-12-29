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
  /** A name of the read files, by its declaration. With `runs`, it is a copy of a function that runs a property. */
  | { readonly kind: "declared"; readonly declaration: AstNode; readonly runs?: boolean };

interface SourceFile {
  readonly path: string;
  readonly code: string;
  readonly nodes: readonly AstNode[];
  /** The exported names, each with its local expression or with the module that it comes from. */
  readonly exports: Map<string, { readonly local: AstNode } | { readonly from: string; readonly name: string }>;
  /** The modules of `export * from`. */
  readonly stars: string[];
}

const EXTENSIONS = ["ts", "tsx", "mts", "cts", "js", "jsx", "mjs", "cjs"];
const SOURCES = [`**/*.{${EXTENSIONS.join(",")}}`];
const SKIPPED = ["node_modules", ".git", "build", "dist", "coverage", "reports"];
/** The functions of `fast-check` that run a property or an arbitrary, and that give a promise. */
const FAST_CHECK_RUNS = new Set(["assert", "sample", "statistics", "asyncModelRun", "scheduledModelRun"]);
const PROPERTIES = new Set(["property", "asyncProperty"]);
/** The functions of this package that run a property. A test compares this list with the sources. */
const TESTKIT_RUNS = new Set(["runModel", "runModelAsync", "checkRelations", "checkRelationsAsync"]);
/** The functions of the test runners that wait for the promise of their callback. The runners do not wait for `describe`. */
const RUNNERS = new Set(["it", "test", "beforeAll", "beforeEach", "afterAll", "afterEach", "before", "after"]);
/** The members of `it` and `test` that make a group of tests, for example `test.describe`. No runner waits for their callback. */
const GROUPS = new Set(["describe", "suite"]);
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

/** This function gives the names that a pattern declares, each with the key that it reads from the value. */
function* namesOf(pattern: AstNode | undefined, key?: string): Generator<{ readonly id: AstNode; readonly key: string | undefined }> {
  if (pattern?.type === "Identifier") yield { id: pattern, key };
  else if (pattern?.type === "AssignmentPattern") yield* namesOf(nodeOf(pattern["left"]), key);
  else if (pattern?.type === "RestElement") yield* namesOf(nodeOf(pattern["argument"]));
  else if (pattern?.type === "TSParameterProperty") yield* namesOf(nodeOf(pattern["parameter"]));
  else if (pattern?.type === "ArrayPattern") for (const element of nodesOf(pattern["elements"])) yield* namesOf(element);
  else if (pattern?.type === "ObjectPattern") {
    for (const property of nodesOf(pattern["properties"])) {
      if (property.type === "RestElement") yield* namesOf(property);
      else yield* namesOf(nodeOf(property["value"]), property["computed"] === true ? undefined : nameOf(property["key"]));
    }
  }
}

/** The names, the scopes and the modules of the read files. */
class Sources {
  readonly files: readonly SourceFile[];
  readonly #byPath: ReadonlyMap<string, SourceFile>;
  readonly #parents = new Map<AstNode, AstNode>();
  readonly #fileOf = new Map<AstNode, SourceFile>();
  readonly #scopes = new Map<AstNode, Map<string, AstNode>>();
  readonly #declarations = new Set<AstNode>();
  /** The declarations that have a value: a variable, or an import. */
  readonly #values = new Map<AstNode, () => Value | undefined>();
  readonly #known = new Map<AstNode, Value | undefined>();

  constructor(sources: Readonly<Record<string, string>>) {
    this.files = Object.entries(sources).map(([path, code]) => this.#read(posix.normalize(path), code));
    this.#byPath = new Map(this.files.map((file) => [file.path, file]));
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
      const whole = nodeOf(node["id"]);
      for (const { id, key } of namesOf(whole)) {
        this.#name(scope, id, () => (id === whole ? this.valueOf(init) : key === undefined ? undefined : this.#member(this.valueOf(init), key)));
      }
    } else if (FUNCTIONS.has(node.type)) {
      this.#name(node.type === "FunctionDeclaration" ? scope : node, nodeOf(node["id"]));
      for (const parameter of nodesOf(node["params"])) for (const { id, key } of namesOf(parameter)) this.#name(node, id, () => (key === "expect" ? { kind: "expect" } : undefined));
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

  /** This function gives the module of an import. A relative path can name a file that the check read. */
  #module(file: SourceFile, from: string): Value {
    if (!from.startsWith(".")) return { kind: "module", from, file: undefined };
    const path = posix.join(posix.dirname(file.path), from);
    const stem = path.replace(/\.[cm]?jsx?$/, "");
    const paths = [path, ...EXTENSIONS.flatMap((end) => [`${stem}.${end}`, `${path}.${end}`, `${path}/index.${end}`])];
    return { kind: "module", from, file: paths.map((each) => this.#byPath.get(each)).find((each) => each !== undefined) };
  }

  /** This function gives the value of a member of a module, or of a member of a function of the test runner. */
  #member(value: Value | undefined, name: string, seen: readonly SourceFile[] = []): Value | undefined {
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
    if (TESTKIT_RUNS.has(name)) return { kind: "run" };
    if (name === "expect") return { kind: "expect" };
    return RUNNERS.has(name) ? { kind: "runner" } : undefined;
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
      if (declaration !== undefined) return this.#values.get(declaration)?.() ?? { kind: "declared", declaration };
      const name = nameOf(node)!;
      return name === "expect" ? { kind: "expect" } : RUNNERS.has(name) ? { kind: "runner" } : undefined;
    }
    if (FUNCTIONS.has(node.type)) return { kind: "declared", declaration: nodeOf(node["id"]) ?? node };
    if (TRANSPARENT.has(node.type)) return this.valueOf(nodeOf(node["expression"]));
    if (node.type === "ConditionalExpression") return this.valueOf(nodeOf(node["consequent"])) ?? this.valueOf(nodeOf(node["alternate"]));
    if (node.type === "MemberExpression") return this.#member(this.valueOf(nodeOf(node["object"])), memberName(node) ?? "");
    // `it.each(rows)` and `test.extend(fixtures)` give a function of the test runner
    if (node.type === "CallExpression" || node.type === "TaggedTemplateExpression") {
      const value = this.valueOf(nodeOf(node["callee"] ?? node["tag"]));
      return value?.kind === "runner" ? value : undefined;
    }
    const loaded = node.type === "AwaitExpression" ? nodeOf(node["argument"]) : undefined;
    const from = loaded?.type === "ImportExpression" ? nameOf(loaded["source"]) : undefined;
    return from === undefined ? undefined : this.#module(this.file(node), from);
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
    if (node.type !== "Identifier" || this.#declarations.has(node)) return false;
    if (/^(?:Import|Export)/.test(parent.type) || (parent.type.startsWith("TS") && !TRANSPARENT.has(parent.type))) return false;
    if (parent["computed"] === true) return true;
    return parent["property"] !== node && parent["key"] !== node && parent["label"] !== node;
  }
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
      const value = sources.reads(node) ? sources.valueOf(node) : undefined;
      if (value?.kind !== "declared") continue;
      const readers = this.#readers.get(value.declaration);
      if (readers === undefined) this.#readers.set(value.declaration, [node]);
      else readers.push(node);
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

  /** This function follows `then` with one function, and `finally`. A `catch` and the second function of `then` take the failure. */
  #step(member: AstNode, node: AstNode): readonly AstNode[] {
    const call = this.#sources.parent(member);
    if (call?.type !== "CallExpression" || call["callee"] !== member || nodesOf(call["arguments"]).length !== 1) return [node];
    return ["then", "finally"].includes(memberName(member) ?? "") ? this.promise(call) : [node];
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
      return this.#variable(target?.kind === "declared" ? target.declaration : undefined, node, true);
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
    if (name === "Array.from" || (callee.type === "MemberExpression" && memberName(callee) === "map")) return this.promise(call, true);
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

  #callers(holder: AstNode): readonly AstNode[] {
    let top = holder;
    let parent = this.#sources.parent(top);
    for (; parent !== undefined && TRANSPARENT.has(parent.type); parent = this.#sources.parent(top)) top = parent;
    if (parent?.type === "CallExpression") return this.callback(parent, top);
    const uses = (this.#readers.get(nodeOf(holder["id"]) ?? holder) ?? []).filter((use) => this.#sources.parent(use)?.type !== "VariableDeclarator");
    // No read code calls this function, or it is a member of an object, whose callers this check does not find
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
 * import with a relative path finds its file in the record.
 */
export function unawaitedPropertiesOf(sources: Readonly<Record<string, string>>, options: PropertyAwaitsOptions = {}): PropertyAwaits {
  const read = new Sources(sources);
  const follower = new Follower(read, options.waiters ?? []);
  const runs = (node: AstNode | undefined): boolean => {
    const value = read.valueOf(node);
    return value?.kind === "run" || (value?.kind === "declared" && value.runs === true);
  };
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
  const files = findFiles({ root: folder, include: options.include ?? SOURCES, ignore: options.ignore, skip: SKIPPED, dot: false });
  return unawaitedPropertiesOf(Object.fromEntries(files.map((file) => [relative(folder, file).replaceAll("\\", "/"), readFileSync(file, "utf8")])), options);
}
