/**
 * A small page for the tests of browser code in Node.js. It has no dependency.
 *
 * - `openTestPage` puts a document, a window and the observers of a browser into the globals, and `close` gives the old globals back.
 * - The page counts what a component leaves: the listeners, the observers and the frames that wait.
 * - It has no layout, no style rules and no script. A selector, a tag of the markup or a member that it does not know throws.
 *
 * A browser test holds the layout, the real events and the style.
 */
import { TestDocument, TestElement, TestFragment, TestNode, TestShadowRoot, TestStyleSheet, TestSvgElement, TestTarget, TestText, kebab } from "./document-nodes.js";
import type { TestBox, TestMutation, TestParent } from "./document-nodes.js";
import { matchesSelector, parseSelector } from "./document-selector.js";

export { TestDocument, TestElement, TestFragment, TestNode, TestParent, TestShadowRoot, TestStyle, TestStyleSheet, TestSvgElement, TestTarget, TestText } from "./document-nodes.js";
export type { TestBox, TestClassList, TestListener, TestListenerOptions, TestMutation } from "./document-nodes.js";
export type { SelectorNode } from "./document-selector.js";

// The turn of the event loop, before a test replaces the timers.
const turn = setImmediate;

/** The options of `openTestPage`. */
export interface TestPageOptions {
  /** The markup of the body at the start: tags with quoted attributes, and texts. */
  readonly body?: string;
  /** The address of the page. The default is `http://localhost/`. */
  readonly url?: string;
  /** The value that `getComputedStyle` gives for each CSS property, for example `--gap` or `color-scheme`. The default is no value. */
  readonly tokens?: Readonly<Record<string, string>>;
  /** With `false`, the page does not change the globals. Give its `document` and its `window` to the code. The default is true. */
  readonly install?: boolean;
}

/** One media query of the page. */
export interface TestMedia {
  readonly media: string;
  readonly matches: boolean;
  /** The count of the listeners that the program keeps on the query. */
  readonly listenerCount: number;
  /** This method changes the answer of the query, and tells its listeners. */
  set(matches: boolean): void;
}

/** What a program keeps in the page. Each count is zero after a component removes all of its parts. */
export interface TestPageLeft {
  /** The listeners on the document, the window, the media queries, and each element of the page. */
  readonly listeners: number;
  /** The observers of changes, sizes and crossings that still observe. */
  readonly observers: number;
  /** The frames that wait. */
  readonly frames: number;
}

/** An open page. */
export interface TestPage {
  readonly document: TestDocument;
  /** The window: the globals of the page as one object. */
  readonly window: TestTarget & Readonly<Record<string, unknown>>;
  readonly body: TestElement;
  /** This method gives the elements that agree with a selector, also in the shadow roots. */
  findAll(selector: string): TestElement[];
  /** This method gives the one element that agrees with a selector. It throws for no element and for more than one. */
  find(selector: string): TestElement;
  /** The element with the focus, also in a shadow root. */
  focused(): TestElement | null;
  /** This method gives the media query with this text. It has the answer `false` until a test sets it. */
  media(query: string): TestMedia;
  /** This method gives an element a new size, and tells the size observers. */
  resize(node: TestElement, size: Partial<TestBox>): void;
  /** This method tells the crossing observers that an element is in the view, or is not. */
  cross(node: TestElement, isIntersecting: boolean): void;
  /** This method sends an event with more fields. The result is true when a listener stopped the default action. */
  send(node: TestTarget, type: string, fields?: Readonly<Record<string, unknown>>): boolean;
  /** This method sends `keydown` and `keyup` with a key. The result is true when a listener of `keydown` stopped the default action. */
  press(node: TestTarget, key: string, fields?: Readonly<Record<string, unknown>>): boolean;
  /** This method writes a text into a field, and sends `input`. */
  type(node: TestElement, text: string): void;
  /** This method runs the frames and the started promises until three turns with no frame. It throws after 1,000 turns. */
  settle(): Promise<void>;
  /** This method gives what the program keeps in the page. */
  left(): TestPageLeft;
  /** This method gives the old globals back. A second call does nothing. */
  close(): void;
}

const VOID_TAGS = new Set(["area", "base", "br", "col", "embed", "hr", "img", "input", "link", "meta", "source", "track", "wbr"]);
const ENTITIES: Readonly<Record<string, string>> = { amp: "&", lt: "<", gt: ">", quot: '"', "#39": "'", nbsp: "\u00a0" };
const decode = (text: string): string =>
  text.replace(/&([^;&\s]*);/g, (whole, name: string) => {
    const value = ENTITIES[name];
    if (value === undefined) throw new SyntaxError(`The test document does not know the entity ${whole}.`);
    return value;
  });

/** This function gives the values of an element: its own style first, then the tokens of the page. The field `colorScheme` reads `color-scheme`. */
function computedStyle(node: TestElement, tokens: Readonly<Record<string, string>>): Readonly<Record<string, unknown>> {
  const getPropertyValue = (name: string): string => node.style.getPropertyValue(name) || (tokens[name] ?? "");
  return new Proxy({ getPropertyValue }, { get: (target, name) => (typeof name === "symbol" || name in target ? Reflect.get(target, name) : getPropertyValue(kebab(name))) });
}

/** This function puts the nodes of a markup at the end of a node. Each tag has its end tag, because the parser repairs nothing. */
export function appendMarkup(parent: TestParent, markup: string): void {
  const document = parent.ownerDocument;
  const piece = /<\/([\w-]+)\s*>|<([\w-]+)((?:\s+[\w:@.-]+(?:\s*=\s*(?:"[^"]*"|'[^']*'))?)*)\s*(\/?)>|([^<]+)/y;
  const fragment = document.createDocumentFragment();
  const open: TestParent[] = [fragment];
  while (piece.lastIndex < markup.length) {
    const start = piece.lastIndex;
    if (markup.startsWith("<!--", start)) {
      const end = markup.indexOf("-->", start + 4);
      if (end === -1) throw new SyntaxError("The test document found a comment with no end.");
      piece.lastIndex = end + 3;
      continue;
    }
    const match = piece.exec(markup);
    if (match === null) throw new SyntaxError(`The test document cannot read the markup at ${JSON.stringify(markup.slice(start, start + 40))}.`);
    const [, end, tag, attributes = "", closed, text] = match;
    const top = open.at(-1) as TestParent;
    if (text !== undefined) top.append(decode(text));
    else if (end !== undefined) {
      if (!(top instanceof TestElement) || top.localName.toLowerCase() !== end.toLowerCase()) throw new SyntaxError(`The test document found </${end}> with no start.`);
      open.pop();
    } else if (tag !== undefined) {
      const space = tag.toLowerCase() === "svg" ? "http://www.w3.org/2000/svg" : top instanceof TestSvgElement ? top.namespaceURI : undefined;
      const node = space === undefined ? document.createElement(tag) : document.createElementNS(space, tag);
      for (const [, name = "", , double, single] of attributes.matchAll(/([\w:@.-]+)(\s*=\s*(?:"([^"]*)"|'([^']*)'))?/g)) node.setAttribute(name, decode(double ?? single ?? ""));
      top.append(node);
      if (closed !== "/" && !VOID_TAGS.has(node.localName)) open.push(node);
    }
  }
  if (open.length > 1) throw new SyntaxError(`The test document found no end of <${(open.at(-1) as TestElement).localName}>.`);
  parent.append(fragment);
}

interface ObserveOptions {
  readonly childList?: boolean;
  readonly attributes?: boolean;
  readonly characterData?: boolean;
  readonly subtree?: boolean;
  readonly attributeFilter?: readonly string[];
}

/** This function tells if an observer of `root` gets a change. */
function wants(root: TestNode, options: ObserveOptions, change: TestMutation): boolean {
  if (change.target !== root && !(options.subtree === true && root.contains(change.target))) return false;
  if (change.type !== "attributes") return options[change.type] === true;
  if (options.attributeFilter !== undefined) return options.attributeFilter.includes(change.attributeName ?? "");
  return options.attributes === true;
}

/** This function makes the class of one kind of box observer, and the function that tells its observers. */
function boxObservers(live: Set<object>): { readonly Observer: new (tell: (entries: readonly unknown[], self: object) => void) => object; tell(node: TestElement, entry: object): void } {
  const all = new Set<{ readonly nodes: Set<TestElement>; readonly run: (entry: object) => void }>();
  class Observer {
    readonly #nodes = new Set<TestElement>();
    readonly #mine: { readonly nodes: Set<TestElement>; readonly run: (entry: object) => void };
    constructor(tell: (entries: readonly unknown[], self: object) => void) {
      this.#mine = { nodes: this.#nodes, run: (entry) => tell([entry], this) };
    }
    observe(node: TestElement): void {
      this.#nodes.add(node);
      this.#keep();
    }
    unobserve(node: TestElement): void {
      this.#nodes.delete(node);
      this.#keep();
    }
    disconnect(): void {
      this.#nodes.clear();
      this.#keep();
    }
    #keep(): void {
      if (this.#nodes.size > 0) {
        live.add(this);
        all.add(this.#mine);
      } else {
        live.delete(this);
        all.delete(this.#mine);
      }
    }
  }
  return {
    Observer,
    tell: (node, entry) => {
      for (const one of [...all]) if (one.nodes.has(node)) one.run({ target: node, ...entry });
    },
  };
}

let openPage: TestPage | undefined;

/** This function opens a page. It throws when a page with its globals is open, because a second page hides the first one. */
export function openTestPage(options: TestPageOptions = {}): TestPage {
  const { body = "", url = "http://localhost/", tokens = {}, install = true } = options;
  if (install && openPage !== undefined) throw new Error("openTestPage: a page is open. Close it first.");
  const location = new URL(url);
  const windowTarget = new TestTarget();
  const document = new TestDocument(location.href, windowTarget);
  const live = new Set<object>();

  // The observers of changes.
  const watchers = new Set<(change: TestMutation) => void>();
  document.record = (change) => {
    for (const watch of [...watchers]) watch(change);
  };
  class PageMutationObserver {
    readonly #tell: (changes: readonly TestMutation[], self: PageMutationObserver) => void;
    readonly #roots = new Map<TestNode, ObserveOptions>();
    #changes: TestMutation[] = [];
    readonly #watch = (change: TestMutation): void => {
      if (![...this.#roots].some(([root, observed]) => wants(root, observed, change))) return;
      this.#changes.push(change);
      if (this.#changes.length > 1) return;
      queueMicrotask(() => {
        const changes = this.takeRecords();
        if (changes.length > 0) this.#tell(changes, this);
      });
    };
    constructor(tell: (changes: readonly TestMutation[], self: PageMutationObserver) => void) {
      this.#tell = tell;
    }
    observe(root: TestNode, observed: ObserveOptions): void {
      if (observed.childList !== true && observed.attributes !== true && observed.characterData !== true && observed.attributeFilter === undefined)
        throw new TypeError("MutationObserver.observe: the options name no kind of change.");
      this.#roots.set(root, observed);
      watchers.add(this.#watch);
      live.add(this);
    }
    disconnect(): void {
      this.#roots.clear();
      this.#changes = [];
      watchers.delete(this.#watch);
      live.delete(this);
    }
    takeRecords(): TestMutation[] {
      return this.#changes.splice(0);
    }
  }
  const sizes = boxObservers(live);
  const crossings = boxObservers(live);

  // The media queries and the frames.
  class PageMedia extends TestTarget implements TestMedia {
    readonly media: string;
    matches = false;
    constructor(media: string) {
      super();
      this.media = media;
    }
    set(matches: boolean): void {
      if (this.matches === matches) return;
      this.matches = matches;
      this.dispatchEvent(Object.assign(new Event("change"), { matches, media: this.media }));
    }
  }
  const medias = new Map<string, PageMedia>();
  const media = (query: string): PageMedia => {
    const one = medias.get(query) ?? new PageMedia(query);
    medias.set(query, one);
    return one;
  };
  const frames = new Map<number, (time: number) => void>();
  let frame = 0;

  const globals: Record<string, unknown> = {
    document,
    location,
    Node: TestNode,
    Element: TestElement,
    HTMLElement: TestElement,
    SVGElement: TestSvgElement,
    Text: TestText,
    DocumentFragment: TestFragment,
    ShadowRoot: TestShadowRoot,
    CSSStyleSheet: TestStyleSheet,
    Event,
    CustomEvent,
    MutationObserver: PageMutationObserver,
    ResizeObserver: sizes.Observer,
    IntersectionObserver: crossings.Observer,
    CSS: { escape: (text: string) => text.replace(/[^\w-]/g, (letter) => `\\${letter}`) },
    matchMedia: media,
    getComputedStyle: (node: TestElement) => computedStyle(node, tokens),
    requestAnimationFrame: (run: (time: number) => void) => {
      frames.set((frame += 1), run);
      return frame;
    },
    cancelAnimationFrame: (id: number) => void frames.delete(id),
  };
  const window = Object.assign(windowTarget, globals, { innerWidth: 1280, innerHeight: 720, devicePixelRatio: 1 }) as unknown as TestPage["window"];
  Object.assign(window, { window, self: window });
  globals["window"] = window;

  const old = Object.keys(globals).map((name) => [name, Object.getOwnPropertyDescriptor(globalThis, name)] as const);
  const findAll = (selector: string): TestElement[] => {
    const parsed = parseSelector(selector);
    return document.documentElement.deep().filter((node) => matchesSelector(node, parsed));
  };
  const send = (node: TestTarget, type: string, fields: Readonly<Record<string, unknown>> = {}): boolean => {
    const event = new Event(type, { bubbles: true, cancelable: true, composed: true });
    for (const [name, value] of Object.entries(fields)) Object.defineProperty(event, name, { configurable: true, value });
    return !node.dispatchEvent(event);
  };

  const page: TestPage = {
    document,
    window,
    body: document.body,
    findAll,
    find: (selector) => {
      const [first, ...more] = findAll(selector);
      if (first === undefined || more.length > 0) throw new Error(`The page has ${String(first === undefined ? 0 : more.length + 1)} elements for ${selector}, not one.`);
      return first;
    },
    focused: () => document.focused,
    media,
    resize: (node, size) => {
      node.box = { ...node.box, ...size };
      sizes.tell(node, { contentRect: node.getBoundingClientRect() });
    },
    cross: (node, isIntersecting) => crossings.tell(node, { isIntersecting, intersectionRatio: isIntersecting ? 1 : 0, boundingClientRect: node.getBoundingClientRect() }),
    send,
    press: (node, key, fields = {}) => {
      const stopped = send(node, "keydown", { key, ...fields });
      send(node, "keyup", { key, ...fields });
      return stopped;
    },
    type: (node, text) => {
      node.value = text;
      send(node, "input");
    },
    settle: async () => {
      for (let quiet = 0, turns = 0; quiet < 3; turns += 1) {
        if (turns === 1000) throw new Error("settle: the page asks for a new frame in each frame, so it has no end.");
        await new Promise<void>((done) => void turn(done));
        const next = [...frames.values()];
        frames.clear();
        quiet = next.length === 0 ? quiet + 1 : 0;
        for (const run of next) run(performance.now());
      }
    },
    left: () => ({
      listeners: [document, windowTarget, ...medias.values(), document.documentElement, ...document.documentElement.deep()].reduce((sum, one) => sum + one.listenerCount, 0),
      observers: live.size,
      frames: frames.size,
    }),
    close: () => {
      if (openPage !== page) return;
      openPage = undefined;
      for (const [name, descriptor] of old) {
        if (descriptor === undefined) Reflect.deleteProperty(globalThis, name);
        else Object.defineProperty(globalThis, name, descriptor);
      }
    },
  };
  appendMarkup(document.body, body);
  if (install) {
    openPage = page;
    for (const [name, value] of Object.entries(globals)) Object.defineProperty(globalThis, name, { configurable: true, writable: true, value });
  }
  return page;
}
