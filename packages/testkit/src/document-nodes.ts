/**
 * The nodes of the small test document: the tree, the attributes, the events, the focus and the parts of a form. They have no layout
 * and no style rules. A member that a browser has and the nodes do not have is `undefined`, so its call throws.
 */
import { matchesSelector, parseSelector } from "./document-selector.js";
import type { SelectorNode } from "./document-selector.js";
import { createFakeEventTarget } from "./fakes.js";
import type { FakeEventTarget, FakeListener } from "./fakes.js";

/** A listener of a node: a function, or an object with `handleEvent`. */
export type TestListener = ((event: Event) => unknown) | { handleEvent(event: Event): unknown };

/** The options of `addEventListener` that the nodes read. */
export type TestListenerOptions = boolean | { readonly capture?: boolean; readonly once?: boolean; readonly passive?: boolean; readonly signal?: AbortSignal };

/** One change of the tree, as a mutation observer gives it. */
export interface TestMutation {
  readonly type: "attributes" | "childList" | "characterData";
  readonly target: TestNode;
  readonly attributeName: string | null;
  readonly oldValue: string | null;
  readonly addedNodes: readonly TestNode[];
  readonly removedNodes: readonly TestNode[];
}

/** An event target with the phases of a browser. The errors of a listener go to the caller of `dispatchEvent`. */
export class TestTarget {
  readonly #kept: FakeEventTarget = createFakeEventTarget();

  addEventListener(type: string, listener: TestListener | null, options: TestListenerOptions = false): void {
    if (listener === null) return;
    const { capture = false, once = false, signal } = typeof options === "boolean" ? { capture: options } : options;
    if (signal?.aborted === true) return;
    this.#kept.addEventListener(type, listener as FakeListener, { capture, once });
    signal?.addEventListener("abort", () => this.removeEventListener(type, listener, capture), { once: true });
  }

  removeEventListener(type: string, listener: TestListener | null, options: boolean | { readonly capture?: boolean } = false): void {
    if (listener !== null) this.#kept.removeEventListener(type, listener as FakeListener, options);
  }

  /** The count of the listeners that this target keeps. A test sees each one that a component leaves. */
  get listenerCount(): number {
    return this.#kept.listeners().length;
  }

  /** The target that gets an event after this one. */
  protected nextTarget(_event: Event): TestTarget | null {
    return null;
  }

  /** The target that a listener of `at` sees. A node in a shadow root is hidden from the outside. */
  protected targetFor(_at: TestTarget): TestTarget {
    return this;
  }

  /** This method sends an event through the capture phase, the target and the bubble phase. The result is false after `preventDefault`. */
  dispatchEvent(event: Event): boolean {
    const path: TestTarget[] = [];
    for (let at: TestTarget | null = this; at !== null; at = at.nextTarget(event)) path.push(at);
    const flags = { stop: false, now: false };
    let current: TestTarget | null = null;
    const field = (get: () => unknown): PropertyDescriptor => ({ configurable: true, get });
    Object.defineProperties(event, {
      target: field(() => (current === null ? this : this.targetFor(current))),
      currentTarget: field(() => current),
      composedPath: { configurable: true, value: () => [...path] },
      stopPropagation: { configurable: true, value: () => void (flags.stop = true) },
      stopImmediatePropagation: { configurable: true, value: () => void (flags.stop = flags.now = true) },
    });
    const run = (at: TestTarget, capture: boolean): void => {
      current = at;
      const kept = at.#kept;
      for (const one of kept.listeners()) {
        if (flags.now) return;
        if (one.type !== event.type || one.capture !== capture || !kept.listeners().includes(one)) continue;
        if (one.once) kept.removeEventListener(one.type, one.listener, one.capture);
        const listener = one.listener as unknown as TestListener;
        if (typeof listener === "function") listener.call(at, event);
        else listener.handleEvent(event);
      }
      const property = (at as unknown as Record<string, unknown>)[`on${event.type}`];
      if (!capture && !flags.now && typeof property === "function") property.call(at, event);
    };
    try {
      for (const at of path.toReversed()) if (!flags.stop) run(at, true);
      for (const at of event.bubbles ? path : path.filter((one) => one === this || one === this.targetFor(one))) if (!flags.stop) run(at, false);
    } finally {
      current = null;
    }
    return !event.defaultPrevented;
  }
}

/** A node of the tree. */
export abstract class TestNode extends TestTarget {
  abstract readonly nodeType: number;
  abstract readonly nodeName: string;
  abstract get textContent(): string;
  abstract set textContent(text: string);
  readonly ownerDocument: TestDocument;
  parentNode: TestParent | null = null;

  constructor(ownerDocument: TestDocument | undefined) {
    super();
    this.ownerDocument = ownerDocument ?? (this as unknown as TestDocument);
  }

  get parentElement(): TestElement | null {
    return this.parentNode instanceof TestElement ? this.parentNode : null;
  }

  /** The top node of the tree of this node. `composed` also goes through the shadow roots. */
  getRootNode(options: { readonly composed?: boolean } = {}): TestNode {
    let top: TestNode = this;
    for (;;) {
      if (top.parentNode !== null) top = top.parentNode;
      else if (options.composed === true && top instanceof TestShadowRoot) top = top.host;
      else return top;
    }
  }

  get isConnected(): boolean {
    return this.getRootNode({ composed: true }) === this.ownerDocument;
  }

  get nextSibling(): TestNode | null {
    return this.#sibling(1);
  }

  get previousSibling(): TestNode | null {
    return this.#sibling(-1);
  }

  #sibling(step: number): TestNode | null {
    const all = this.parentNode?.childNodes;
    return all?.[all.indexOf(this) + step] ?? null;
  }

  contains(node: TestNode | null): boolean {
    for (let at = node; at !== null; at = at.parentNode) if (at === this) return true;
    return false;
  }

  remove(): void {
    this.parentNode?.removeChild(this);
  }

  before(...nodes: readonly (TestNode | string)[]): void {
    this.parentNode?.place(nodes, this);
  }

  after(...nodes: readonly (TestNode | string)[]): void {
    this.parentNode?.place(nodes, this.nextSibling);
  }

  replaceWith(...nodes: readonly (TestNode | string)[]): void {
    this.before(...nodes);
    if (!nodes.includes(this)) this.remove();
  }

  /** This method copies the node. With `deep`, it also copies the nodes below it. The copy has no listeners. */
  abstract cloneNode(deep?: boolean): TestNode;

  protected override nextTarget(event: Event): TestTarget | null {
    return this.parentNode ?? (this instanceof TestShadowRoot && event.composed ? this.host : null);
  }

  protected override targetFor(at: TestTarget): TestTarget {
    let target: TestNode = this;
    for (;;) {
      const root = target.getRootNode();
      if (!(root instanceof TestShadowRoot) || (at instanceof TestNode && inside(at, root))) return target;
      target = root.host;
    }
  }
}

/** This function tells if a node is below a root, also through more shadow roots. */
function inside(node: TestNode, root: TestShadowRoot): boolean {
  for (let at: TestNode = node; ; ) {
    const top = at.getRootNode();
    if (top === root) return true;
    if (!(top instanceof TestShadowRoot)) return false;
    at = top.host;
  }
}

/** A text of the tree. */
export class TestText extends TestNode {
  readonly nodeType = 3;
  readonly nodeName = "#text";
  #data: string;

  constructor(ownerDocument: TestDocument, data: string) {
    super(ownerDocument);
    this.#data = data;
  }

  get data(): string {
    return this.#data;
  }

  set data(text: string) {
    const oldValue = this.#data;
    this.#data = String(text);
    this.ownerDocument.record({ type: "characterData", target: this, attributeName: null, oldValue, addedNodes: [], removedNodes: [] });
  }

  get textContent(): string {
    return this.#data;
  }

  set textContent(text: string) {
    this.data = text;
  }

  cloneNode(): TestText {
    return new TestText(this.ownerDocument, this.#data);
  }
}

/** A node with children. */
export abstract class TestParent extends TestNode {
  readonly #kids: TestNode[] = [];

  get childNodes(): readonly TestNode[] {
    return this.#kids;
  }

  get children(): readonly TestElement[] {
    return this.#kids.filter((kid) => kid instanceof TestElement);
  }

  get childElementCount(): number {
    return this.children.length;
  }

  get firstChild(): TestNode | null {
    return this.#kids[0] ?? null;
  }

  get lastChild(): TestNode | null {
    return this.#kids.at(-1) ?? null;
  }

  get firstElementChild(): TestElement | null {
    return this.children[0] ?? null;
  }

  get lastElementChild(): TestElement | null {
    return this.children.at(-1) ?? null;
  }

  get textContent(): string {
    return this.#kids.map((kid) => kid.textContent).join("");
  }

  set textContent(text: string) {
    this.replaceChildren(...(text === "" || text === null ? [] : [String(text)]));
  }

  /** This method moves nodes to the place before `next`, or to the end. A string becomes a text, and a fragment gives its children. */
  place(nodes: readonly (TestNode | string)[], next: TestNode | null): void {
    const kids = nodes.flatMap((node) => (node instanceof TestFragment ? [...node.childNodes] : [node instanceof TestNode ? node : new TestText(this.ownerDocument, String(node))]));
    for (const kid of kids) if (kid.contains(this)) throw new Error("HierarchyRequestError: a node cannot go into itself.");
    let before = next;
    while (before !== null && kids.includes(before)) before = before.nextSibling;
    for (const kid of kids) kid.remove();
    this.#kids.splice(before === null ? this.#kids.length : this.#kids.indexOf(before), 0, ...kids);
    for (const kid of kids) kid.parentNode = this;
    if (kids.length > 0) this.#tell(kids, []);
  }

  #tell(addedNodes: readonly TestNode[], removedNodes: readonly TestNode[]): void {
    this.ownerDocument.record({ type: "childList", target: this, attributeName: null, oldValue: null, addedNodes, removedNodes });
  }

  append(...nodes: readonly (TestNode | string)[]): void {
    this.place(nodes, null);
  }

  prepend(...nodes: readonly (TestNode | string)[]): void {
    this.place(nodes, this.firstChild);
  }

  appendChild<T extends TestNode>(node: T): T {
    this.place([node], null);
    return node;
  }

  insertBefore<T extends TestNode>(node: T, next: TestNode | null): T {
    if (next !== null && next.parentNode !== this) throw new Error("NotFoundError: the next node is not a child of this node.");
    this.place([node], next);
    return node;
  }

  removeChild<T extends TestNode>(node: T): T {
    const index = this.#kids.indexOf(node);
    if (index < 0) throw new Error("NotFoundError: the node is not a child of this node.");
    this.#kids.splice(index, 1);
    node.parentNode = null;
    this.#tell([], [node]);
    return node;
  }

  replaceChildren(...nodes: readonly (TestNode | string)[]): void {
    for (const kid of [...this.#kids]) kid.remove();
    this.place(nodes, null);
  }

  /** Each element below this node, in the order of the tree. A shadow root is not a child, so its elements are not here. */
  protected below(): TestElement[] {
    return this.children.flatMap((kid) => [kid, ...kid.below()]);
  }

  querySelectorAll(selector: string): TestElement[] {
    const parsed = parseSelector(selector);
    const scope = this instanceof TestElement ? this : undefined;
    return this.below().filter((node) => matchesSelector(node, parsed, scope));
  }

  querySelector(selector: string): TestElement | null {
    return this.querySelectorAll(selector)[0] ?? null;
  }
}

/** A fragment: its children move when it goes into the tree. */
export class TestFragment extends TestParent {
  readonly nodeType = 11;
  readonly nodeName: string = "#document-fragment";

  cloneNode(deep = false): TestFragment {
    const copy = new TestFragment(this.ownerDocument);
    if (deep) copy.append(...this.childNodes.map((kid) => kid.cloneNode(true)));
    return copy;
  }
}

/** A made-up style sheet. It keeps its text, and it applies no rule. */
export class TestStyleSheet {
  text = "";
  /** One rule. A program that writes a value into the first rule finds it here. */
  readonly cssRules: readonly { readonly style: TestStyle }[] = [{ style: new TestStyle(() => undefined) }];

  replaceSync(text: string): void {
    this.text = text;
  }
}

/** A shadow root. A selector and the text of the page do not go into it. `find` of the page does. */
export class TestShadowRoot extends TestFragment {
  override readonly nodeName: string = "#shadow-root";
  readonly host: TestElement;
  readonly mode: "open" | "closed";
  adoptedStyleSheets: readonly TestStyleSheet[] = [];

  constructor(host: TestElement, mode: "open" | "closed") {
    super(host.ownerDocument);
    this.host = host;
    this.mode = mode;
  }

  /** The element with the focus, as this root sees it. */
  get activeElement(): TestElement | null {
    return focusIn(this, this.ownerDocument.focused);
  }
}

/** This function gives the element of a root that has the focus, or the host around it. */
function focusIn(root: TestNode, focused: TestElement | null): TestElement | null {
  for (let at = focused; at !== null; ) {
    const top = at.getRootNode();
    if (top === root) return at;
    if (!(top instanceof TestShadowRoot)) return null;
    at = top.host;
  }
  return null;
}

const CLOSERS: Readonly<Record<string, string>> = { '"': '"', "'": "'", "(": ")" };

/** This function splits the text of a style at its semicolons. A string or a parenthesis with no end takes the rest, as in CSS. */
function declarationsOf(text: string): string[] {
  const parts: string[] = [];
  let start = 0;
  for (let at = 0; at < text.length; at += 1) {
    const closer = CLOSERS[text[at] as string];
    if (closer !== undefined) {
      const end = text.indexOf(closer, at + 1);
      if (end === -1) break;
      at = end;
    } else if (text[at] === ";") {
      parts.push(text.slice(start, at));
      start = at + 1;
    }
  }
  return [...parts, text.slice(start)];
}

/** This function gives the CSS name of a property of a style object, for example `color-scheme` for `colorScheme`. */
export const kebab = (name: string): string => name.replace(/[A-Z]/g, (letter) => `-${letter.toLowerCase()}`);

/** The inline style of an element. A property, for example `style.zIndex`, also reads and writes its value. */
export class TestStyle {
  readonly #values = new Map<string, string>();
  readonly #changed: (text: string) => void;

  constructor(changed: (text: string) => void) {
    this.#changed = changed;
    return new Proxy(this, {
      get: (_target, name) => {
        if (typeof name === "symbol") return Reflect.get(this, name) as unknown;
        if (!(name in this)) return this.getPropertyValue(kebab(name));
        const value = Reflect.get(this, name, this) as unknown;
        return typeof value === "function" ? (value.bind(this) as unknown) : value;
      },
      set: (_target, name, value) => {
        if (name === "cssText") this.cssText = String(value);
        else this.setProperty(kebab(String(name)), value === null ? "" : String(value));
        return true;
      },
    });
  }

  get cssText(): string {
    return [...this.#values].map(([name, value]) => `${name}: ${value};`).join(" ");
  }

  set cssText(text: string) {
    this.read(text);
    this.#changed(this.cssText);
  }

  /** This method reads the text of the attribute `style`. A semicolon in a string or in parentheses does not end a value. */
  read(text: string): void {
    this.#values.clear();
    for (const part of declarationsOf(text)) {
      const colon = part.indexOf(":");
      if (colon > 0) this.#values.set(part.slice(0, colon).trim(), part.slice(colon + 1).trim());
    }
  }

  setProperty(name: string, value: string): void {
    if (value === "") this.#values.delete(name);
    else this.#values.set(name, String(value));
    this.#changed(this.cssText);
  }

  getPropertyValue(name: string): string {
    return this.#values.get(name) ?? "";
  }

  removeProperty(name: string): string {
    const old = this.getPropertyValue(name);
    this.setProperty(name, "");
    return old;
  }
}

/** The classes of an element. A change writes the attribute `class`. */
export interface TestClassList extends Iterable<string> {
  readonly length: number;
  contains(name: string): boolean;
  add(...names: readonly string[]): void;
  remove(...names: readonly string[]): void;
  toggle(name: string, on?: boolean): boolean;
}

/** The place and the size of an element. The document has no layout, so a test sets the box. */
export interface TestBox {
  readonly left: number;
  readonly top: number;
  readonly width: number;
  readonly height: number;
}

const DISABLED_TAGS = new Set(["button", "input", "select", "textarea", "fieldset", "option", "optgroup"]);

/** An element. */
export class TestElement extends TestParent implements SelectorNode {
  readonly nodeType = 1;
  readonly localName: string;
  readonly namespaceURI: string;
  readonly style: TestStyle;
  /** The box that the size and the place of the element come from. A test sets it. */
  box: TestBox = { left: 0, top: 0, width: 0, height: 0 };
  scrollTop = 0;
  scrollLeft = 0;
  scrollHeight = 0;
  scrollWidth = 0;
  returnValue = "";
  /** The files of an input of the type `file`. A test sets them. */
  files: readonly unknown[] | null = null;
  readonly #attributes = new Map<string, string>();
  #shadow: TestShadowRoot | null = null;
  #value: string | undefined;
  #checked: boolean | undefined;
  /** The option of the last `selectedIndex`, or `null` for a place with no option. */
  #picked: TestElement | null | undefined;

  declare id: string;
  declare title: string;
  declare type: string;
  declare name: string;
  declare alt: string;
  declare placeholder: string;
  declare lang: string;
  declare dir: string;
  declare rel: string;
  declare target: string;
  declare htmlFor: string;
  declare className: string;
  declare hidden: boolean;
  declare disabled: boolean;
  declare open: boolean;
  declare required: boolean;
  declare readOnly: boolean;
  declare multiple: boolean;

  constructor(ownerDocument: TestDocument, localName: string, namespaceURI: string) {
    super(ownerDocument);
    this.localName = localName;
    this.namespaceURI = namespaceURI;
    this.style = new TestStyle((text) => this.#write("style", text === "" ? null : text));
  }

  get tagName(): string {
    return this instanceof TestSvgElement ? this.localName : this.localName.toUpperCase();
  }

  get nodeName(): string {
    return this.tagName;
  }

  // The attributes.

  #write(name: string, value: string | null): void {
    const oldValue = this.getAttribute(name);
    if (value === null && oldValue === null) return;
    if (value === null) this.#attributes.delete(name);
    else this.#attributes.set(name, value);
    this.ownerDocument.record({ type: "attributes", target: this, attributeName: name, oldValue, addedNodes: [], removedNodes: [] });
    if (name === "open" && this.localName === "details" && (value === null) !== (oldValue === null)) queueMicrotask(() => this.dispatchEvent(new Event("toggle")));
  }

  getAttribute(name: string): string | null {
    return this.#attributes.get(this.#key(name)) ?? null;
  }

  hasAttribute(name: string): boolean {
    return this.#attributes.has(this.#key(name));
  }

  setAttribute(name: string, value: string): void {
    this.#write(this.#key(name), String(value));
    if (this.#key(name) === "style") this.style.read(String(value));
  }

  removeAttribute(name: string): void {
    this.#write(this.#key(name), null);
    if (this.#key(name) === "style") this.style.read("");
  }

  toggleAttribute(name: string, on: boolean = !this.hasAttribute(name)): boolean {
    if (!on) this.removeAttribute(name);
    else if (!this.hasAttribute(name)) this.setAttribute(name, "");
    return on;
  }

  getAttributeNames(): string[] {
    return [...this.#attributes.keys()];
  }

  /** The names of the attributes of HTML have no case. The names of SVG have. */
  #key(name: string): string {
    return this instanceof TestSvgElement ? name : name.toLowerCase();
  }

  get dataset(): Record<string, string | undefined> {
    const key = (name: string | symbol): string => `data-${kebab(String(name))}`;
    return new Proxy<Record<string, string | undefined>>({}, {
      get: (_target, name) => this.getAttribute(key(name)) ?? undefined,
      set: (_target, name, value) => (this.setAttribute(key(name), String(value)), true),
      has: (_target, name) => this.hasAttribute(key(name)),
      deleteProperty: (_target, name) => (this.removeAttribute(key(name)), true),
      ownKeys: () => this.getAttributeNames().filter((name) => name.startsWith("data-")).map((name) => name.slice(5).replace(/-([a-z])/g, (_all, letter: string) => letter.toUpperCase())),
      getOwnPropertyDescriptor: (_target, name) => (this.hasAttribute(key(name)) ? { configurable: true, enumerable: true, value: this.getAttribute(key(name)) } : undefined),
    });
  }

  get classList(): TestClassList {
    const names = (): string[] => [...new Set((this.getAttribute("class") ?? "").split(/\s+/).filter(Boolean))];
    const write = (all: readonly string[]): void => this.setAttribute("class", all.join(" "));
    const list: TestClassList = {
      get length() {
        return names().length;
      },
      contains: (name) => names().includes(name),
      add: (...more) => write([...new Set([...names(), ...more])]),
      remove: (...less) => write(names().filter((name) => !less.includes(name))),
      toggle: (name, on = !names().includes(name)) => {
        if (on) list.add(name);
        else list.remove(name);
        return on;
      },
      [Symbol.iterator]: () => names()[Symbol.iterator](),
    };
    return list;
  }

  // The tree.

  get nextElementSibling(): TestElement | null {
    const all = this.parentNode?.children;
    return all?.[all.indexOf(this) + 1] ?? null;
  }

  get previousElementSibling(): TestElement | null {
    const all = this.parentNode?.children;
    return all?.[all.indexOf(this) - 1] ?? null;
  }

  matches(selector: string): boolean {
    return matchesSelector(this, parseSelector(selector), this);
  }

  closest(selector: string): TestElement | null {
    const parsed = parseSelector(selector);
    for (let at: TestElement | null = this; at !== null; at = at.parentElement) if (matchesSelector(at, parsed, this)) return at;
    return null;
  }

  cloneNode(deep = false): TestElement {
    const copy = this.ownerDocument.createElementNS(this.namespaceURI, this.localName);
    for (const [name, value] of this.#attributes) copy.setAttribute(name, value);
    if (deep) copy.append(...this.childNodes.map((kid) => kid.cloneNode(true)));
    return copy;
  }

  attachShadow(options: { readonly mode: "open" | "closed" }): TestShadowRoot {
    if (this.#shadow !== null) throw new Error("NotSupportedError: the element has a shadow root.");
    return (this.#shadow = new TestShadowRoot(this, options.mode));
  }

  get shadowRoot(): TestShadowRoot | null {
    return this.#shadow?.mode === "open" ? this.#shadow : null;
  }

  /** Each element below this one, also in the shadow roots, open and closed. */
  deep(): TestElement[] {
    return [...(this.#shadow?.children ?? []), ...this.children].flatMap((kid) => [kid, ...kid.deep()]);
  }

  // The parts of a form, a table, a details box and a dialog.

  get options(): readonly TestElement[] {
    return this.querySelectorAll("option");
  }

  get value(): string {
    if (this.localName === "option") return this.getAttribute("value") ?? this.textContent;
    if (this.localName === "select") return this.#selected()?.value ?? "";
    return this.#value ?? (this.localName === "textarea" ? this.textContent : (this.getAttribute("value") ?? ""));
  }

  set value(text: string) {
    this.#picked = undefined;
    if (["input", "select", "textarea"].includes(this.localName)) this.#value = String(text);
    else this.setAttribute("value", text);
  }

  /** The selected option of a `select`: from the last `selectedIndex` or `value`, else from the markup. */
  #selected(): TestElement | undefined {
    const { options } = this;
    if (this.#picked === null) return undefined;
    if (this.#picked !== undefined && options.includes(this.#picked)) return this.#picked;
    if (this.#value !== undefined) return options.find((one) => one.value === this.#value);
    return options.find((one) => one.hasAttribute("selected")) ?? (this.multiple ? undefined : options[0]);
  }

  /** The place of the selected option of a `select`, from 0. It is -1 with no selected option, and for each other element. */
  get selectedIndex(): number {
    const option = this.localName === "select" ? this.#selected() : undefined;
    return option === undefined ? -1 : this.options.indexOf(option);
  }

  /** A place with no option selects nothing, as in a browser. On an element that is not a `select`, this changes nothing. */
  set selectedIndex(index: number) {
    if (this.localName !== "select") return;
    this.#value = undefined;
    this.#picked = this.options[index] ?? null;
  }

  get checked(): boolean {
    return this.#checked ?? this.hasAttribute("checked");
  }

  set checked(on: boolean) {
    this.#checked = on;
    if (!on || this.type !== "radio" || this.name === "") return;
    const group = (this.closest("form") ?? this.getRootNode()) as TestParent;
    for (const other of group.querySelectorAll('input[type="radio"]')) if (other !== this && other.name === this.name) other.#checked = false;
  }

  get form(): TestElement | null {
    return this.closest("form");
  }

  get rows(): readonly TestElement[] {
    return this.querySelectorAll("tr").filter((row) => row.closest("table") === this.closest("table"));
  }

  get cells(): readonly TestElement[] {
    return this.children.filter((kid) => ["td", "th"].includes(kid.localName));
  }

  get caption(): TestElement | null {
    return this.querySelector(":scope > caption");
  }

  get tHead(): TestElement | null {
    return this.querySelector(":scope > thead");
  }

  get tBodies(): readonly TestElement[] {
    return this.querySelectorAll(":scope > tbody");
  }

  get colSpan(): number {
    return Number(this.getAttribute("colspan") ?? 1);
  }

  set colSpan(count: number) {
    this.setAttribute("colspan", String(count));
  }

  get tabIndex(): number {
    const given = this.getAttribute("tabindex");
    if (given !== null) return Number(given);
    return ["button", "input", "select", "textarea", "summary"].includes(this.localName) || (this.localName === "a" && this.hasAttribute("href")) ? 0 : -1;
  }

  set tabIndex(index: number) {
    this.setAttribute("tabindex", String(index));
  }

  get href(): string {
    return this.#address("href");
  }

  set href(address: string) {
    this.setAttribute("href", address);
  }

  get src(): string {
    return this.#address("src");
  }

  set src(address: string) {
    this.setAttribute("src", address);
  }

  #address(name: string): string {
    const given = this.getAttribute(name);
    return given === null ? "" : (URL.parse(given, this.ownerDocument.baseURI)?.href ?? given);
  }

  show(): void {
    this.setAttribute("open", "");
  }

  showModal(): void {
    if (this.hasAttribute("open")) throw new Error("InvalidStateError: the dialog is open.");
    this.setAttribute("open", "");
  }

  close(value?: string): void {
    if (!this.hasAttribute("open")) return;
    this.removeAttribute("open");
    if (value !== undefined) this.returnValue = value;
    queueMicrotask(() => this.dispatchEvent(new Event("close")));
  }

  // The size. The document has no layout.

  get clientWidth(): number {
    return this.box.width;
  }

  get clientHeight(): number {
    return this.box.height;
  }

  get offsetWidth(): number {
    return this.box.width;
  }

  get offsetHeight(): number {
    return this.box.height;
  }

  getBoundingClientRect(): TestBox & { readonly x: number; readonly y: number; readonly right: number; readonly bottom: number } {
    const { left, top, width, height } = this.box;
    return { left, top, width, height, x: left, y: top, right: left + width, bottom: top + height };
  }

  getClientRects(): readonly TestBox[] {
    return this.isConnected ? [this.getBoundingClientRect()] : [];
  }

  scrollIntoView(): void {}

  // The focus and the press.

  get #off(): boolean {
    return DISABLED_TAGS.has(this.localName) && (this.disabled || this.closest("fieldset[disabled]") !== null);
  }

  focus(): void {
    if (this.#off || !this.isConnected || this.tabIndex < 0 && !this.hasAttribute("tabindex")) return;
    this.ownerDocument.moveFocus(this);
  }

  blur(): void {
    if (this.ownerDocument.focused === this) this.ownerDocument.moveFocus(null);
  }

  /** This method presses the element, with the default action of a browser: it submits a form, changes a tick or opens a details box. */
  click(): void {
    if (this.#off) return;
    const tick = this.localName === "input" && ["checkbox", "radio"].includes(this.type);
    const old = tick ? this.checked : false;
    if (tick) this.checked = this.type === "radio" ? true : !old;
    const go = this.dispatchEvent(new Event("click", { bubbles: true, cancelable: true, composed: true }));
    if (tick) {
      if (!go) this.checked = old;
      else if (this.checked !== old) for (const type of ["input", "change"]) this.dispatchEvent(new Event(type, { bubbles: true }));
      return;
    }
    if (!go) return;
    const button = this.closest("button, input");
    const kind = button?.getAttribute("type") ?? (button?.localName === "button" ? "submit" : "text");
    if (button !== null && kind === "submit") button.form?.dispatchEvent(Object.assign(new Event("submit", { bubbles: true, cancelable: true }), { submitter: button }));
    const details = this.closest("summary")?.parentElement;
    if (button === null && details?.localName === "details") details.toggleAttribute("open");
  }
}

/** An element of SVG. Its tag and its attributes keep their case. */
export class TestSvgElement extends TestElement {}

const TEXTS: Readonly<Record<string, string>> = { id: "id", title: "title", type: "type", name: "name", alt: "alt", placeholder: "placeholder", lang: "lang", dir: "dir", rel: "rel", target: "target", htmlFor: "for", className: "class" };
const FLAGS: Readonly<Record<string, string>> = { hidden: "hidden", disabled: "disabled", open: "open", required: "required", readOnly: "readonly", multiple: "multiple" };

// The type of an input and of a button has a default value. The other text properties are empty with no attribute.
const typeOf = (node: TestElement): string => (node.localName === "input" ? "text" : node.localName === "button" ? "submit" : "");

for (const [property, name] of Object.entries(TEXTS))
  Object.defineProperty(TestElement.prototype, property, {
    configurable: true,
    get(this: TestElement) {
      return this.getAttribute(name) ?? (name === "type" ? typeOf(this) : "");
    },
    set(this: TestElement, value: string) {
      this.setAttribute(name, value);
    },
  });
for (const [property, name] of Object.entries(FLAGS))
  Object.defineProperty(TestElement.prototype, property, {
    configurable: true,
    get(this: TestElement) {
      return this.hasAttribute(name);
    },
    set(this: TestElement, on: boolean) {
      this.toggleAttribute(name, Boolean(on));
    },
  });

const HTML = "http://www.w3.org/1999/xhtml";
const SVG = "http://www.w3.org/2000/svg";

/** The document of a test. */
export class TestDocument extends TestParent {
  readonly nodeType = 9;
  readonly nodeName = "#document";
  readonly documentElement: TestElement;
  readonly head: TestElement;
  readonly body: TestElement;
  /** The address that a relative address of an element starts from. */
  readonly baseURI: string;
  /** The window of the document. It gets each event of the document that bubbles. */
  readonly defaultView: TestTarget;
  readonly readyState = "complete";
  visibilityState: "visible" | "hidden" = "visible";
  adoptedStyleSheets: readonly TestStyleSheet[] = [];
  /** The function that gets each change of the tree. The observers of the page set it. */
  record: (change: TestMutation) => void = () => undefined;
  #focused: TestElement | null = null;

  constructor(baseURI: string, defaultView: TestTarget) {
    super(undefined);
    this.baseURI = baseURI;
    this.defaultView = defaultView;
    this.documentElement = this.createElement("html");
    this.head = this.createElement("head");
    this.body = this.createElement("body");
    this.documentElement.append(this.head, this.body);
    this.append(this.documentElement);
  }

  protected override nextTarget(): TestTarget {
    return this.defaultView;
  }

  get hidden(): boolean {
    return this.visibilityState === "hidden";
  }

  createElement(tag: string): TestElement {
    return new TestElement(this, tag.toLowerCase(), HTML);
  }

  createElementNS(space: string | null, tag: string): TestElement {
    return space === SVG ? new TestSvgElement(this, tag, SVG) : new TestElement(this, tag, space ?? "");
  }

  createTextNode(text: string): TestText {
    return new TestText(this, String(text));
  }

  createDocumentFragment(): TestFragment {
    return new TestFragment(this);
  }

  getElementById(id: string): TestElement | null {
    return this.below().find((node) => node.id === id && id !== "") ?? null;
  }

  /** The element with the focus, also in a shadow root. A program reads `activeElement`. */
  get focused(): TestElement | null {
    return this.#focused?.isConnected === true ? this.#focused : null;
  }

  get activeElement(): TestElement {
    return focusIn(this, this.focused) ?? this.body;
  }

  /** This method moves the focus and sends the events of the two elements. */
  moveFocus(next: TestElement | null): void {
    const last = this.focused;
    if (last === next) return;
    const send = (node: TestElement | null, type: string, bubbles: boolean, relatedTarget: TestElement | null): unknown =>
      node?.dispatchEvent(Object.assign(new Event(type, { bubbles, composed: true }), { relatedTarget }));
    this.#focused = null;
    send(last, "blur", false, next);
    send(last, "focusout", true, next);
    this.#focused = next;
    send(next, "focus", false, last);
    send(next, "focusin", true, last);
  }

  cloneNode(): TestNode {
    throw new Error("The test document has no copy of itself. Open a second page with `install: false`.");
  }
}
