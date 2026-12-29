import * as fc from "fast-check";
import { afterEach, describe, expect, it, vi } from "vitest";
import { appendMarkup, openTestPage } from "./document.js";
import type { TestElement, TestPage, TestPageOptions } from "./document.js";

let page: TestPage | undefined;
const open = (body = "", options: TestPageOptions = {}): TestPage => (page = openTestPage({ body, ...options }));
afterEach(() => page?.close());

describe("the globals of the page", () => {
  it("go in at the start and out at the end", () => {
    const before = Object.getOwnPropertyDescriptor(globalThis, "Event");
    const one = open("<main></main>", { url: "https://site.test/a/" });
    const inside = globalThis as unknown as Record<string, { href?: string } | undefined>;
    expect(inside["document"]).toBe(one.document);
    expect(inside["location"]?.href).toBe("https://site.test/a/");
    expect(() => openTestPage()).toThrow("a page is open");
    one.close();
    one.close();
    expect("document" in globalThis).toBe(false);
    expect("matchMedia" in globalThis).toBe(false);
    expect(Object.getOwnPropertyDescriptor(globalThis, "Event")).toEqual(before);
  });

  it("stay as they are with `install: false`", () => {
    const one = openTestPage({ install: false });
    expect("document" in globalThis).toBe(false);
    expect(one.window["document"]).toBe(one.document);
  });
});

describe("the markup", () => {
  it("gives the tree, the texts and the attributes", () => {
    const { body, find } = open(`<!-- a note --><ul class="list"><li data-key="a b">1 &lt; 2</li><li hidden><input type='checkbox' checked></li></ul><svg viewBox="0 0 1 1"><path d="M0"/></svg>`);
    expect(find("li[data-key]").textContent).toBe("1 < 2");
    expect(find("li[data-key]").dataset["key"]).toBe("a b");
    expect(find("input").checked).toBe(true);
    expect(find("svg").getAttribute("viewBox")).toBe("0 0 1 1");
    expect(find("path").tagName).toBe("path");
    expect(body.children.map((node) => node.tagName)).toEqual(["UL", "svg"]);
  });

  it.each(["<p>", "</p>", "<p></b>", "<p a=1></p>", "a &copy; b", "<p"])("refuses %s", (markup) => {
    const { body } = open("<i></i>");
    expect(() => appendMarkup(body, markup)).toThrow(SyntaxError);
    expect(body.children).toHaveLength(1);
  });
});

describe("the texts of a page with odd parts", () => {
  it("reads a long run of open signs in one pass", () => {
    const { body, document } = open("");
    appendMarkup(body, "&!".repeat(200_000));
    expect(body.textContent).toHaveLength(400_000);
    const node = document.createElement("i");
    node.style.cssText = "(".repeat(200_000);
    expect(node.style.cssText).toBe("");
  });

  it("decodes the entity after a sign that starts no entity", () => {
    const { body } = open("a & b &lt; c &x&amp;");
    expect(body.textContent).toBe("a & b < c &x&");
  });

  it("goes past a comment, and refuses one with no end", () => {
    const { body } = open("a<!-- <b> - -- > -->b<!---->c");
    expect(body.textContent).toBe("abc");
    expect(() => appendMarkup(body, "<!-->")).toThrow("a comment with no end");
  });

  it("splits a style at the semicolons outside a string and a parenthesis", () => {
    const { document } = open("");
    const node = document.createElement("i");
    node.style.cssText = `--a: "x;y"; --b: url(p;q) 'r;s';; --c: 1; --d: (e; --f: 2`;
    expect(["--a", "--b", "--c", "--d", "--f"].map((name) => node.style.getPropertyValue(name))).toEqual([`"x;y"`, "url(p;q) 'r;s'", "1", "(e; --f: 2", ""]);
  });
});

describe("the selectors", () => {
  const MARKUP = `<main id="top"><table><tbody><tr data-key="a"><td><button class="pick big" lang="en-US">A</button></td></tr><tr data-key="b, c"><td><button class="pick">B</button></td></tr></tbody></table></main>`;
  it.each([
    ["button", "A B"],
    [".pick.big", "A"],
    ['tr[data-key="b, c"] .pick', "B"],
    ["tr[data-key='a'] > td > button, td > button.big", "A"],
    ["tbody > button", ""],
    ["button:not(.big)", "B"],
    ["#top [lang|=en]", "A"],
    ['button[class^="pick b"], [class$=big], [class*="k b"], button[class~=big]', "A"],
    ["main   table>tbody  *>button", "A B"],
  ])("%s finds %j", (selector, wanted) => {
    const { document } = open(MARKUP);
    expect(document.querySelectorAll(selector).map((node) => node.textContent).join(" ")).toBe(wanted);
  });

  it("`:scope` names the element of the query", () => {
    const { find } = open("<div><p>a<p2>b</p2></p></div><p>c</p>");
    expect(find("div").querySelectorAll(":scope > p").map((node) => node.textContent)).toEqual(["ab"]);
  });

  it.each(["a:hover", "a + b", "a ~ b", "", "a,", "[x", "a >", "> a", ":not(a", "a::before"])("%j throws", (selector) => {
    const { body } = open();
    expect(() => body.querySelectorAll(selector)).toThrow("does not know the selector");
  });
});

describe("the tree", () => {
  it("agrees with a list after each sequence of moves", async () => {
    const { document } = open();
    const move = fc.record({ how: fc.constantFrom("append", "prepend", "before", "after", "remove", "replaceWith"), node: fc.nat(5), other: fc.nat(5) });
    await fc.assert(
      fc.property(fc.array(move, { maxLength: 30 }), (moves) => {
        const parent = document.createElement("div");
        const nodes = Array.from({ length: 6 }, (_, i) => Object.assign(document.createElement("i"), { id: String(i) }));
        let list: number[] = [];
        for (const { how, node, other } of moves) {
          const [a, b] = [nodes[node] as TestElement, nodes[other] as TestElement];
          const without = list.filter((one) => one !== node);
          const at = without.indexOf(other);
          if (how === "append") parent.append(a), (list = [...without, node]);
          else if (how === "prepend") parent.prepend(a), (list = [node, ...without]);
          else if (how === "remove") a.remove(), (list = without);
          else if (node !== other && at >= 0) {
            b[how as "before"](a);
            list = how === "before" ? without.toSpliced(at, 0, node) : how === "after" ? without.toSpliced(at + 1, 0, node) : without.toSpliced(at, 1, node);
          }
          expect(parent.children.map((one) => Number(one.id))).toEqual(list);
          expect(nodes.filter((one) => one.parentNode === parent)).toHaveLength(list.length);
        }
      }),
    );
  });

  it("refuses a node in itself, and moves the children of a fragment", () => {
    const { document, body } = open("<p><b></b></p>");
    const [p] = body.children as [TestElement];
    expect(() => p.querySelector("b")?.append(p)).toThrow("HierarchyRequestError");
    const fragment = document.createDocumentFragment();
    fragment.append("a", document.createElement("i"));
    p.before(fragment);
    expect(body.childNodes.map((node) => node.nodeName)).toEqual(["#text", "I", "P"]);
    expect(fragment.childNodes).toHaveLength(0);
  });

  it("keeps the properties and the attributes equal", () => {
    const { document, body } = open();
    const node = document.createElement("a");
    node.classList.add("one", "two");
    expect(node.classList.toggle("one")).toBe(false);
    node.dataset["rowKey"] = "7";
    node.hidden = true;
    node.style.setProperty("--gap", "2px");
    node.href = "/b?c";
    expect(node.getAttributeNames()).toEqual(["class", "data-row-key", "hidden", "style", "href"]);
    expect([node.className, Object.keys(node.dataset), node.getAttribute("style"), node.href]).toEqual(["two", ["rowKey"], "--gap: 2px;", "http://localhost/b?c"]);
    node.setAttribute("style", "z-index: 3; background: url(a;b)");
    expect((node.style as unknown as { zIndex: string }).zIndex).toBe("3");
    expect(node.style.getPropertyValue("background")).toBe("url(a;b)");
    const copy = node.cloneNode(true);
    body.append(node, copy);
    expect(copy.getAttribute("href")).toBe("/b?c");
  });
});

describe("the events", () => {
  it("go down in the capture phase and up in the bubble phase", () => {
    const { document, body, window, find } = open("<p><b></b></p>");
    const seen: string[] = [];
    for (const [name, node] of Object.entries({ window, document, body, p: find("p"), b: find("b") }))
      for (const capture of [true, false]) node.addEventListener("click", (event) => seen.push(`${name}${capture ? "+" : "-"}${(event.target as unknown as TestElement).localName}`), { capture });
    find("b").click();
    expect(seen).toEqual(["window+b", "document+b", "body+b", "p+b", "b+b", "b-b", "p-b", "body-b", "document-b", "window-b"]);
    seen.length = 0;
    find("b").dispatchEvent(new Event("click"));
    expect(seen.filter((one) => one.includes("-"))).toEqual(["b-b"]);
  });

  it("stop, run one time, and end with a signal", () => {
    const { find, send, left } = open("<p><b></b></p>");
    const run = vi.fn();
    const stop = new AbortController();
    find("b").addEventListener("x", (event) => event.stopPropagation(), { once: true });
    find("p").addEventListener("x", run, { signal: stop.signal });
    send(find("b"), "x");
    expect(run).toHaveBeenCalledTimes(0);
    send(find("b"), "x");
    expect(run).toHaveBeenCalledTimes(1);
    expect(left().listeners).toBe(1);
    stop.abort();
    expect(left().listeners).toBe(0);
  });

  it("show the host in place of a node in a shadow root", () => {
    const { body, find, findAll, document } = open("<x-a></x-a>");
    const root = find("x-a").attachShadow({ mode: "closed" });
    appendMarkup(root, "<button>go</button>");
    const targets: unknown[] = [];
    body.addEventListener("click", (event) => targets.push(event.target));
    root.addEventListener("click", (event) => targets.push(event.target));
    const button = find("button");
    button.click();
    expect(targets).toEqual([button, find("x-a")]);
    button.dispatchEvent(new Event("click", { bubbles: true }));
    expect(targets).toHaveLength(3);
    expect(find("x-a").shadowRoot).toBeNull();
    expect(document.querySelector("button")).toBeNull();
    expect(findAll("button")).toEqual([button]);
    button.focus();
    expect([document.activeElement, root.activeElement, page?.focused()]).toEqual([find("x-a"), button, button]);
  });
});

describe("the default actions", () => {
  it("submit a form, change a tick, and do nothing for a disabled button", () => {
    const { find } = open(`<form><input type="checkbox"><button>send</button><button type="button" id="b">no</button></form>`);
    const seen: string[] = [];
    for (const type of ["submit", "input", "change"]) find("form").addEventListener(type, (event) => seen.push(event.type));
    find("button:not(#b)").click();
    find("#b").click();
    find("input").click();
    expect(seen).toEqual(["submit", "input", "change"]);
    expect(find("input").checked).toBe(true);
    find("input").addEventListener("click", (event) => event.preventDefault());
    find("input").click();
    expect(find("input").checked).toBe(true);
    find("button:not(#b)").disabled = true;
    find("button:not(#b)").click();
    expect(seen).toHaveLength(3);
  });

  it("select an option by its place, also with two equal values, and by its value after that", () => {
    const { find } = open(`<select><option value="1">a</option><option value="2" selected>b</option><option value="2">c</option></select><p>x</p>`);
    const menu = find("select");
    expect([menu.selectedIndex, menu.value]).toEqual([1, "2"]);
    menu.selectedIndex = 2;
    expect([menu.selectedIndex, menu.value]).toEqual([2, "2"]);
    menu.selectedIndex = -1;
    expect([menu.selectedIndex, menu.value]).toEqual([-1, ""]);
    menu.value = "1";
    expect([menu.selectedIndex, menu.value]).toEqual([0, "1"]);
    menu.value = "9";
    expect([menu.selectedIndex, menu.value]).toEqual([-1, ""]);
    // A removed option is not selected. The menu then has the option of its markup.
    menu.selectedIndex = 0;
    menu.options[0]!.remove();
    expect([menu.selectedIndex, menu.value]).toEqual([0, "2"]);
    expect(find("p").selectedIndex).toBe(-1);
  });

  it("keep the value of an input when a program sets its `selectedIndex`", () => {
    const { find } = open(`<input value="markup">`);
    find("input").value = "abc";
    find("input").selectedIndex = 0;
    expect([find("input").value, find("input").selectedIndex]).toEqual(["abc", -1]);
  });

  it("open a details box, and give the value of a select", async () => {
    const { find, settle } = open(`<details><summary>s</summary></details><select><option>a</option><option value="2" selected>b</option></select>`);
    const toggled = vi.fn();
    find("details").addEventListener("toggle", toggled);
    find("summary").click();
    await settle();
    expect([find("details").open, toggled.mock.calls.length, find("select").value]).toEqual([true, 1, "2"]);
    find("select").value = "a";
    expect(find("select").value).toBe("a");
    find("select").value = "z";
    expect(find("select").value).toBe("");
  });

  it("have one radio button of a group", () => {
    const { findAll } = open(`<input type="radio" name="g" checked><input type="radio" name="g"><input type="radio" name="h" checked>`);
    findAll("input")[1]?.click();
    expect(findAll("input").map((one) => one.checked)).toEqual([false, true, true]);
  });

  it("move the focus, and not to a disabled or a removed element", () => {
    const { find, focused, document, body } = open(`<input id="a"><input id="b"><input id="c" disabled><p></p>`);
    const seen: string[] = [];
    for (const type of ["focusin", "focusout"]) body.addEventListener(type, (event) => seen.push(`${type} ${(event.target as unknown as TestElement).id}`));
    for (const id of ["#a", "#b", "#c", "p"]) find(id).focus();
    expect(seen).toEqual(["focusin a", "focusout a", "focusin b"]);
    expect(focused()).toBe(find("#b"));
    find("#b").remove();
    expect([focused(), document.activeElement]).toEqual([null, body]);
  });

  it("read the rows and the cells of a table with no inner table", () => {
    const { findAll } = open(`<table><thead><tr><th>h</th></tr></thead><tbody><tr><td><table><tbody><tr><td>in</td></tr></tbody></table></td></tr></tbody></table>`);
    const [table] = findAll("table") as [TestElement];
    expect([table.rows.length, table.tBodies.length, table.tHead?.rows[0]?.cells[0]?.textContent]).toEqual([2, 1, "h"]);
  });
});

describe("the window", () => {
  // The program code of a page, as a component has it.
  const component = (host: TestElement): (() => void) => {
    const g = globalThis as unknown as { MutationObserver: new (tell: () => void) => { observe(node: unknown, o: object): void; disconnect(): void }; matchMedia(q: string): TestElement; requestAnimationFrame(run: () => void): number };
    const draw = (): void => void (host.textContent = `drawn ${String(Number(/\d+/.exec(host.textContent)?.[0] ?? 0) + 1)}`);
    const scheme = g.matchMedia("(prefers-color-scheme: dark)");
    const observer = new g.MutationObserver(draw);
    observer.observe(host.ownerDocument.documentElement, { attributes: true, attributeFilter: ["data-theme"] });
    scheme.addEventListener("change", draw);
    host.addEventListener("click", draw);
    g.requestAnimationFrame(draw);
    return () => {
      observer.disconnect();
      scheme.removeEventListener("change", draw);
      host.removeEventListener("click", draw);
    };
  };

  it("counts what a component leaves", async () => {
    const { find, settle, left, media, document } = open("<main></main>");
    const end = component(find("main"));
    expect(left()).toEqual({ listeners: 2, observers: 1, frames: 1 });
    await settle();
    media("(prefers-color-scheme: dark)").set(true);
    media("(prefers-color-scheme: dark)").set(true);
    document.documentElement.setAttribute("data-theme", "dark");
    document.documentElement.setAttribute("data-theme", "light");
    document.documentElement.setAttribute("lang", "en");
    await settle();
    expect(find("main").textContent).toBe("drawn 3");
    end();
    expect(left()).toEqual({ listeners: 0, observers: 0, frames: 0 });
  });

  it("gives the changes below an element to an observer of its tree", async () => {
    const { body, find, settle, window } = open("<p>a</p>");
    const seen: string[] = [];
    const Observer = window["MutationObserver"] as new (tell: (all: { type: string; oldValue: string | null }[]) => void) => { observe(node: unknown, o: object): void };
    new Observer((all) => seen.push(all.map((one) => `${one.type} ${String(one.oldValue)}`).join())).observe(body, { childList: true, characterData: true, subtree: true });
    (find("p").firstChild as unknown as { data: string }).data = "b";
    find("p").append("c");
    find("p").id = "x";
    await settle();
    expect(seen).toEqual(["characterData a,childList null"]);
    expect(() => new Observer(() => undefined).observe(body, {})).toThrow(TypeError);
  });

  it("tells the observers of a size and of a crossing", () => {
    const { find, resize, cross, window, left } = open("<main></main>");
    const seen: unknown[] = [];
    type Observer = new (tell: (all: { contentRect?: { width: number }; isIntersecting?: boolean }[]) => void) => { observe(node: unknown): void; disconnect(): void };
    const size = new (window["ResizeObserver"] as Observer)(([one]) => seen.push(one?.contentRect?.width));
    const view = new (window["IntersectionObserver"] as Observer)(([one]) => seen.push(one?.isIntersecting));
    size.observe(find("main"));
    view.observe(find("main"));
    resize(find("main"), { width: 320 });
    cross(find("main"), true);
    size.disconnect();
    resize(find("main"), { width: 10 });
    expect([seen, find("main").clientWidth, left().observers]).toEqual([[320, true], 10, 1]);
  });

  it("gives the tokens of a theme, and refuses frames with no end", async () => {
    const { find, settle, window, type, press } = open(`<input style="color: red">`, { tokens: { "--gap": "4px", "color-scheme": "light dark" } });
    const styleOf = window["getComputedStyle"] as (node: unknown) => Readonly<Record<string, string>> & { getPropertyValue(name: string): string };
    expect(["--gap", "color", "--no"].map((name) => styleOf(find("input")).getPropertyValue(name))).toEqual(["4px", "red", ""]);
    // A page also reads a value as a field of the style, as in a browser.
    expect(["colorScheme", "color", "backgroundColor"].map((name) => styleOf(find("input"))[name])).toEqual(["light dark", "red", ""]);
    const keys: string[] = [];
    find("input").addEventListener("keydown", (event) => (keys.push((event as unknown as { key: string }).key), event.preventDefault()));
    type(find("input"), "abc");
    expect([find("input").value, press(find("input"), "Enter"), keys]).toEqual(["abc", true, ["Enter"]]);
    const again = (): unknown => (window["requestAnimationFrame"] as (run: () => void) => number)(again);
    again();
    await expect(settle()).rejects.toThrow("no end");
  });
});
