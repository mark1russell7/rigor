/**
 * The selectors of the small test document. The parser reads a subset of CSS and throws for each other form, so a test does not pass
 * because a selector silently found nothing.
 */

/** The parts of an element that a selector reads. */
export interface SelectorNode {
  readonly localName: string;
  readonly parentElement: SelectorNode | null;
  getAttribute(name: string): string | null;
}

type Test = (node: SelectorNode, scope: SelectorNode | undefined) => boolean;

/** One compound selector, and its relation to the compound before it. */
interface Step {
  readonly child: boolean;
  readonly tests: readonly Test[];
}

/** A parsed selector list. Each member is one complex selector. */
export type Selector = readonly (readonly Step[])[];

const NAME = /[\w-]+/y;
const ATTRIBUTE = /\[\s*([\w:-]+)\s*(?:([~^$*|]?=)\s*(?:"([^"]*)"|'([^']*)'|([\w-]+))\s*)?\]/y;

const wordsOf = (node: SelectorNode, name: string): string[] => (node.getAttribute(name) ?? "").split(/\s+/).filter(Boolean);

function attributeTest(name: string, sign: string | undefined, wanted: string): Test {
  return (node) => {
    const value = node.getAttribute(name);
    if (value === null) return false;
    switch (sign) {
      case undefined: return true;
      case "=": return value === wanted;
      case "~=": return wordsOf(node, name).includes(wanted);
      case "^=": return wanted !== "" && value.startsWith(wanted);
      case "$=": return wanted !== "" && value.endsWith(wanted);
      case "*=": return wanted !== "" && value.includes(wanted);
      default: return value === wanted || value.startsWith(`${wanted}-`);
    }
  };
}

/** This function parses a selector list: tags, `*`, `#id`, classes, attributes, `:scope`, `:not()`, the space, `>` and the comma. */
export function parseSelector(text: string): Selector {
  let at = 0;
  const refuse = (): never => {
    throw new SyntaxError(`The test document does not know the selector ${JSON.stringify(text)} at the position ${String(at)}.`);
  };
  const read = (pattern: RegExp): RegExpExecArray | undefined => {
    pattern.lastIndex = at;
    const match = pattern.exec(text);
    if (match === null) return undefined;
    at = pattern.lastIndex;
    return match;
  };
  const name = (): string => read(NAME)?.[0] ?? refuse();

  const compound = (): Test[] => {
    const tests: Test[] = [];
    const tag = read(/\*|[a-zA-Z][\w-]*/y)?.[0];
    if (tag !== undefined) tests.push(tag === "*" ? () => true : (node) => node.localName.toLowerCase() === tag.toLowerCase());
    for (;;) {
      if (read(/\./y)) {
        const wanted = name();
        tests.push((node) => wordsOf(node, "class").includes(wanted));
      } else if (read(/#/y)) {
        const wanted = name();
        tests.push((node) => node.getAttribute("id") === wanted);
      } else if (read(/:scope(?![\w-])/y)) {
        tests.push((node, scope) => node === scope);
      } else if (read(/:not\(\s*/y)) {
        const inner = list(true);
        tests.push((node, scope) => !matchesSelector(node, inner, scope));
      } else {
        const match = read(ATTRIBUTE);
        if (match === undefined) break;
        tests.push(attributeTest(match[1] as string, match[2], match[3] ?? match[4] ?? match[5] ?? ""));
      }
    }
    return tests.length === 0 ? refuse() : tests;
  };

  const complex = (): Step[] => {
    const steps: Step[] = [{ child: false, tests: compound() }];
    for (;;) {
      const space = read(/\s+/y) !== undefined;
      const child = read(/>/y) !== undefined;
      if (child) read(/\s+/y);
      else if (!space || at === text.length || text[at] === "," || text[at] === ")") return steps;
      steps.push({ child, tests: compound() });
    }
  };

  function list(nested: boolean): Selector {
    const all: Step[][] = [];
    do {
      read(/\s+/y);
      all.push(complex());
      read(/\s+/y);
    } while (read(/,/y));
    if (nested ? !read(/\)/y) : at !== text.length) refuse();
    return all;
  }

  return list(false);
}

function matchesSteps(node: SelectorNode, steps: readonly Step[], last: number, scope: SelectorNode | undefined): boolean {
  const step = steps[last] as Step;
  if (!step.tests.every((test) => test(node, scope))) return false;
  if (last === 0) return true;
  for (let up = node.parentElement; up !== null; up = up.parentElement) {
    if (matchesSteps(up, steps, last - 1, scope)) return true;
    if (step.child) return false;
  }
  return false;
}

/** This function tells if an element agrees with a parsed selector. `scope` is the element that `:scope` names. */
export function matchesSelector(node: SelectorNode, selector: Selector, scope?: SelectorNode): boolean {
  return selector.some((steps) => matchesSteps(node, steps, steps.length - 1, scope));
}
