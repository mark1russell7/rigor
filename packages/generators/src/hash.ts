/**
 * The content hash of a document: SHA-256 of a string or of bytes, and a canonical JSON form of a value.
 *
 * The hash is the same on each platform. On Node, `sha256Hex` of UTF-8 input or of bytes uses `node:crypto` for speed.
 * `createSha256()` hashes bytes that come in parts, for example the chunks of a file upload. Its digest is the digest of all the bytes.
 * The portable code reads the same bytes. It runs where the platform has no `node:crypto`, for example in browsers.
 * `canonicalHash(value)` is `sha256Hex(canonicalJson(value))`: equal values give equal hashes, also when their keys have another order.
 */
import { bytesOf } from "./utf8.ts";

/** The round constants of SHA-256. */
const K: readonly number[] = [
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5, 0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe,
  0x9bdc06a7, 0xc19bf174, 0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da, 0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7,
  0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967, 0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85, 0xa2bfe8a1, 0xa81a664b,
  0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070, 0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
  0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
];

/** The initial hash value of SHA-256 (FIPS 180-4, section 5.3.3). */
const IV: readonly number[] = [0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19];

/** The options of `sha256Hex`. */
export interface Sha256Options {
  /**
   * The bytes that the hash reads, as in `fnv1a32`:
   *
   * - `"utf8"` (the default): the UTF-8 bytes. A lone surrogate becomes the bytes of U+FFFD, as `TextEncoder` writes them.
   * - `"wtf8"`: the UTF-8 bytes of each code point. A lone surrogate becomes its own 3 bytes (WTF-8).
   *
   * For a string without a lone surrogate, the two inputs give the same hash. The option has no effect on bytes.
   */
  readonly input?: "utf8" | "wtf8";
}

/** A SHA-256 hash of bytes that come in parts. `createSha256()` makes one. */
export interface Sha256 {
  /** This method adds the bytes to the hash, and gives the same hash. After `digest`, it causes an `Error`. */
  update(bytes: Uint8Array): Sha256;
  /** This method gives the digest of all the bytes, as 64 lowercase hex characters. A second call causes an `Error`. */
  digest(): string;
}

/** The part of a hash of `node:crypto` that this module uses. */
interface NodeHash {
  update(data: string | Uint8Array, encoding?: "utf8"): NodeHash;
  digest(encoding: "hex"): string;
}

/** The part of `node:crypto` that `sha256Hex` and `createSha256` use. */
interface NodeCrypto {
  createHash(algorithm: "sha256"): NodeHash;
}

/** The `node:crypto` module, `null` where the platform has none, or `undefined` before the first look. */
let nodeCrypto: NodeCrypto | null | undefined;

/**
 * This function gives `node:crypto` through `process.getBuiltinModule` (Node 22.3 and later), or `null` in a browser or on an older
 * Node. It needs no import, so the module still loads in a browser.
 */
function builtinCrypto(): NodeCrypto | null {
  if (nodeCrypto === undefined) {
    nodeCrypto = null;
    try {
      const proc = (globalThis as { process?: { getBuiltinModule?: (id: string) => unknown } }).process;
      const found = typeof proc?.getBuiltinModule === "function" ? (proc.getBuiltinModule("node:crypto") as NodeCrypto | undefined) : undefined;
      if (typeof found?.createHash === "function") nodeCrypto = found;
    } catch {
      nodeCrypto = null;
    }
  }
  return nodeCrypto;
}

/**
 * This function gives the SHA-256 digest of the bytes of a string, or of a `Uint8Array`, as 64 lowercase hex characters.
 * For a string, the option `input` selects the bytes of a lone surrogate. It is not for passwords: it has no salt and no cost.
 *
 * On Node, each input goes through `node:crypto`. Node writes a lone surrogate as the bytes of U+FFFD, as `TextEncoder`
 * does, so the hash is the hash of the portable code. For the input `"wtf8"`, this function writes the bytes of a lone surrogate.
 */
export function sha256Hex(value: string | Uint8Array, options?: Sha256Options): string {
  const input = options?.input ?? "utf8";
  if (input !== "utf8" && input !== "wtf8") throw new RangeError(`sha256Hex: input is "utf8" or "wtf8", not ${String(input)}.`);
  if (typeof value !== "string") {
    checkBytes(value, "sha256Hex");
    return createSha256().update(value).digest();
  }
  const wtf8 = input === "wtf8";
  const crypto = builtinCrypto();
  // Without a lone surrogate, the two inputs have the same bytes. Then Node reads the string with no copy.
  if (crypto !== null && (!wtf8 || (value as string & { isWellFormed(): boolean }).isWellFormed())) return crypto.createHash("sha256").update(value, "utf8").digest("hex");
  return createSha256().update(bytesOf(value, wtf8)).digest();
}

/** This function rotates the 32 bits of `x` to the right by `n`. */
const rotr = (x: number, n: number): number => (x >>> n) | (x << (32 - n));

/** This function reads the block of 64 bytes at `off` of `view` into the state `h`. The array `w` holds the 64 words of the schedule. */
function compressBlock(h: Uint32Array, w: Uint32Array, view: DataView, off: number): void {
  for (let i = 0; i < 16; i++) w[i] = view.getUint32(off + 4 * i);
  for (let i = 16; i < 64; i++) {
    const a = w[i - 15]!;
    const b = w[i - 2]!;
    const s0 = rotr(a, 7) ^ rotr(a, 18) ^ (a >>> 3);
    const s1 = rotr(b, 17) ^ rotr(b, 19) ^ (b >>> 10);
    w[i] = (w[i - 16]! + s0 + w[i - 7]! + s1) >>> 0;
  }
  let a = h[0]!;
  let b = h[1]!;
  let c = h[2]!;
  let d = h[3]!;
  let e = h[4]!;
  let f = h[5]!;
  let g = h[6]!;
  let k = h[7]!;
  for (let i = 0; i < 64; i++) {
    const s1 = rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25);
    const ch = (e & f) ^ (~e & g);
    const t1 = (k + s1 + ch + K[i]! + w[i]!) >>> 0;
    const s0 = rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22);
    const maj = (a & b) ^ (a & c) ^ (b & c);
    const t2 = (s0 + maj) >>> 0;
    k = g;
    g = f;
    f = e;
    e = (d + t1) >>> 0;
    d = c;
    c = b;
    b = a;
    a = (t1 + t2) >>> 0;
  }
  h[0] = (h[0]! + a) >>> 0;
  h[1] = (h[1]! + b) >>> 0;
  h[2] = (h[2]! + c) >>> 0;
  h[3] = (h[3]! + d) >>> 0;
  h[4] = (h[4]! + e) >>> 0;
  h[5] = (h[5]! + f) >>> 0;
  h[6] = (h[6]! + g) >>> 0;
  h[7] = (h[7]! + k) >>> 0;
}

/** This function gives the state of the hash as 64 lowercase hex characters. */
function hexOf(h: Uint32Array): string {
  let out = "";
  for (let i = 0; i < 8; i++) out += h[i]!.toString(16).padStart(8, "0");
  return out;
}

/** This function causes an `Error` for a hash that gave its digest. */
function checkOpen(done: boolean): void {
  if (done) throw new Error("createSha256: the hash gave its digest. Make a new hash with createSha256().");
}

/** This function causes a `TypeError` for a value that is not a `Uint8Array`, with the name of the caller. A `Buffer` and a value from another realm pass. */
function checkBytes(bytes: unknown, caller: string): asserts bytes is Uint8Array {
  if (typedArrayName.call(bytes as object) !== "Uint8Array") {
    throw new TypeError(`${caller}: the bytes are a Uint8Array, not ${bytes === null ? "null" : typeof bytes === "object" ? brandOf(bytes) : typeof bytes}.`);
  }
}

/**
 * This function makes a SHA-256 hash of bytes that come in parts. The digest of the parts is the digest of all the bytes in one part.
 * On Node, the hash goes through `node:crypto`. In a browser, the portable code reads each block of 64 bytes as it comes.
 * The hash keeps one block of 64 bytes, not the parts.
 */
export function createSha256(): Sha256 {
  const crypto = builtinCrypto();
  return crypto === null ? portableParts() : nodeParts(crypto.createHash("sha256"));
}

/** This function gives the hash of parts over a hash of `node:crypto`, with the checks of the portable code. */
function nodeParts(hash: NodeHash): Sha256 {
  let done = false;
  const self: Sha256 = {
    update(bytes) {
      checkOpen(done);
      checkBytes(bytes, "createSha256");
      hash.update(bytes);
      return self;
    },
    digest() {
      checkOpen(done);
      done = true;
      return hash.digest("hex");
    },
  };
  return self;
}

/** This function gives the hash of parts with no API of the platform. */
function portableParts(): Sha256 {
  const h = Uint32Array.from(IV);
  const w = new Uint32Array(64);
  const block = new Uint8Array(64);
  const view = new DataView(block.buffer);
  // The bytes of the block that are not yet read, and the count of all the bytes.
  let fill = 0;
  let length = 0;
  let done = false;
  const self: Sha256 = {
    update(bytes) {
      checkOpen(done);
      checkBytes(bytes, "createSha256");
      length += bytes.length;
      let i = 0;
      if (fill > 0) {
        i = Math.min(64 - fill, bytes.length);
        block.set(bytes.subarray(0, i), fill);
        fill += i;
        if (fill < 64) return self;
        compressBlock(h, w, view, 0);
        fill = 0;
      }
      // The full blocks are read where they are, with no copy.
      if (bytes.length - i >= 64) {
        const from = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
        for (; bytes.length - i >= 64; i += 64) compressBlock(h, w, from, i);
      }
      if (i < bytes.length) {
        block.set(bytes.subarray(i), 0);
        fill = bytes.length - i;
      }
      return self;
    },
    digest() {
      checkOpen(done);
      done = true;
      const bits = length * 8;
      block[fill++] = 0x80;
      if (fill > 56) {
        block.fill(0, fill);
        compressBlock(h, w, view, 0);
        fill = 0;
      }
      block.fill(0, fill, 56);
      view.setUint32(56, Math.floor(bits / 0x100000000));
      view.setUint32(60, bits >>> 0);
      compressBlock(h, w, view, 0);
      return hexOf(h);
    },
  };
  return self;
}

/** The options of `canonicalJson` and `canonicalHash`. */
export interface CanonicalOptions {
  /**
   * The form of the values that JSON does not have:
   *
   * - `"jcs"` (the default): RFC 8785. `NaN`, an infinite number and a string with a lone surrogate cause a `RangeError`.
   * - `"json"`: the form of `JSON.stringify`. `NaN` and an infinite number become `null`, and a lone surrogate becomes an escape.
   */
  readonly form?: "jcs" | "json";
  /**
   * The form of a `bigint`. `"error"` (the default) causes a `TypeError`, as `JSON.stringify` does.
   * `"suffix"` writes the digits and the letter `n`, for example `12n`. This text is not JSON, so use it only for a key.
   */
  readonly bigint?: "error" | "suffix";
  /**
   * The form of a `Date`, a `RegExp`, a `Map`, a `Set` and a `bigint`:
   *
   * - `"none"` (the default): a `Date` gives the text of its `toJSON`, as in `JSON.stringify`.
   *   A `RegExp`, a `Map` and a `Set` cause a `TypeError`, because `JSON.stringify` writes them as `{}` and loses their content.
   * - `"typed"`: each value gets a tag with its type and its value, for example `Date(0)`, `RegExp("/a/g")`, `Map([1,"a"])`, `Set(1,2)` and `12n`.
   *
   * An `undefined` in a `Map` or a `Set` has the text `null`. Thus `new Set([undefined])` and `new Set([null])` have the same form.
   *
   * The entries of a `Map` and the items of a `Set` are in the order of their text. Thus the order of insertion does not change the form.
   * With `"typed"`, the default of `bigint` is `"suffix"`. The text with tags is not JSON, so use it only for a key or a hash.
   */
  readonly tags?: "none" | "typed";
}

/** The getter of `RegExp.prototype.source`. It causes a `TypeError` for an object with no slot of a `RegExp`. */
const sourceOf = Object.getOwnPropertyDescriptor(RegExp.prototype, "source")!.get!;

/** The getter of the `Symbol.toStringTag` of the typed arrays. It gives `undefined` for an object that is not a typed array. */
const typedArrayName = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(Uint8Array.prototype) as object, Symbol.toStringTag)!.get! as (this: object) => string | undefined;

/** The types that the option `tags: "typed"` writes with a tag. */
const tagged: ReadonlySet<string> = new Set(["Date", "RegExp", "Map", "Set"]);

/** This function gives the brand of an object: the tag of `Object.prototype.toString`. The brand is the same in each realm. */
const brandOf = (o: object): string => Object.prototype.toString.call(o).slice(8, -1);

/** This function is true when `method` accepts `o` as its `this`. Thus it tests an internal slot, the same in each realm. */
function hasSlot(method: (...args: never[]) => unknown, o: object): boolean {
  try {
    Reflect.apply(method, o, []);
    return true;
  } catch {
    return false;
  }
}

/**
 * This function gives the primitive value of a boxed `Number`, `String`, `Boolean` or `BigInt`, as `JSON.stringify` does.
 * For each other object, it gives the object.
 */
function unboxed(o: object, brand: string): unknown {
  if (brand === "Number" && hasSlot(Number.prototype.valueOf, o)) return Number(o);
  if (brand === "String" && hasSlot(String.prototype.valueOf, o)) return String(o);
  if (brand === "Boolean" && hasSlot(Boolean.prototype.valueOf, o)) return Boolean.prototype.valueOf.call(o);
  if (brand === "BigInt" && hasSlot(BigInt.prototype.valueOf, o)) return BigInt.prototype.valueOf.call(o);
  return o;
}

/**
 * This function sorts the keys of an object in the order of their UTF-16 code units, as `Array.prototype.sort` does with no compare function.
 * The keys are different strings, so each correct sort gives the same order. For a short list, an insertion sort does less work.
 */
function sortKeys(keys: string[]): void {
  if (keys.length > 16) {
    keys.sort();
    return;
  }
  for (let i = 1; i < keys.length; i++) {
    const k = keys[i]!;
    let j = i - 1;
    while (j >= 0 && keys[j]! > k) {
      keys[j + 1] = keys[j]!;
      j--;
    }
    keys[j + 1] = k;
  }
}

/**
 * This function gives the canonical form of a value. The default form is RFC 8785 (JCS):
 *
 * - The keys of each object are in the order of their UTF-16 code units, with no whitespace.
 * - The numbers and the strings have the form of `JSON.stringify`, which is the form of RFC 8785.
 * - A key with the value `undefined` is not in the form. An `undefined` in an array, a hole of an array, and `undefined` as the value become `null`.
 * - An object with a method `toJSON`, for example a `Date`, gives the form of the result of that method.
 *   When the result is `undefined`, the key stays with the value `null`. `JSON.stringify` leaves such a key out.
 * - A boxed `Number`, `String`, `Boolean` or `BigInt` gives the form of its primitive value, as in `JSON.stringify`.
 * - A plain object, an `arguments` object and a typed array give the form of their own enumerable keys with a text name.
 * - An array gives only its items. A key of an array with a name, and each symbol key, are not in the form, as in `JSON.stringify`.
 * - Each other object causes a `TypeError`, because `JSON.stringify` writes it as `{}` and loses its content.
 *   Examples are a `Map`, a `Set`, a `RegExp`, an `Error`, a `WeakMap` and a `Promise`.
 * - A function, a symbol and a cycle cause a `TypeError`.
 * - With the option `tags: "typed"`, a `Date`, a `RegExp`, a `Map` and a `Set` get a tag with their value. The option has the forms.
 *
 * The type of an object comes from `Object.prototype.toString` and from its internal slots. Thus a value from another realm gets the same form.
 * An object with its own `Symbol.toStringTag` needs a method `toJSON`. The form does not see private fields.
 *
 * The text of each error ends with the place of the value as a JSON Pointer. An item of a `Map` or a `Set` has the index of its entry.
 * A string with a lone surrogate is not in the error, only its place. For a key, this is the place of its object. The depth of a value has no limit, except the memory.
 *
 * `canonicalJson(JSON.parse(canonicalJson(v)))` is equal to `canonicalJson(v)`, with no tags.
 */
export function canonicalJson(value: unknown, options?: CanonicalOptions): string {
  const form = options?.form ?? "jcs";
  const tags = options?.tags ?? "none";
  if (tags !== "none" && tags !== "typed") throw new RangeError(`canonicalJson: tags is "none" or "typed", not ${String(tags)}.`);
  const typed = tags === "typed";
  const bigint = options?.bigint ?? (typed ? "suffix" : "error");
  if (form !== "jcs" && form !== "json") throw new RangeError(`canonicalJson: form is "jcs" or "json", not ${String(form)}.`);
  if (bigint !== "error" && bigint !== "suffix") throw new RangeError(`canonicalJson: bigint is "error" or "suffix", not ${String(bigint)}.`);
  const jcs = form === "jcs";
  // The fault of this call. Each open object adds its key while the fault leaves. Thus a value with no fault does no work for its place.
  let fault: Fault | undefined;
  const fail = (Type: Fault["Type"], problem: string, ofKey = false): never => {
    fault = { Type, problem, ofKey, keys: [] };
    throw fault;
  };
  // This function adds the key of an open object to the fault. An error of a getter or a method toJSON is not a fault, and it stays as it is.
  const leaves = (e: unknown, key: string | number): unknown => {
    if (fault === undefined || e !== fault) return e;
    // The place of a bad key is the place of its object.
    if (fault.ofKey) fault.ofKey = false;
    else fault.keys.push(key);
    return e;
  };
  // The open objects are the objects on the path from the value to the current object. An object on the path again is a cycle.
  // The first objects of the path are in an array, so that a plain object needs no hash of its identity. The deep part is in a set.
  const path: object[] = [];
  const deep = new Set<object>();
  const enter = (o: object): void => {
    for (let i = 0; i < path.length; i++) if (path[i] === o) fail(TypeError, "the value has a cycle.");
    if (deep.size > 0 && deep.has(o)) fail(TypeError, "the value has a cycle.");
    if (path.length < SHALLOW) path.push(o);
    else deep.add(o);
  };
  // The objects leave in the reverse order of their entry. Thus the last object is in the set when the set is not empty.
  const leave = (o: object): void => {
    if (deep.size > 0) deep.delete(o);
    else path.pop();
  };
  const text = (s: string, isKey?: boolean): string => {
    if (jcs && !(s as string & { isWellFormed(): boolean }).isWellFormed()) {
      // The error does not hold the string, because the string can be a secret.
      fail(RangeError, `a ${isKey ? "key" : "string"} has a lone surrogate at the index ${s.search(/\p{Surrogate}/u)}, which RFC 8785 does not allow.`, isKey);
    }
    return JSON.stringify(s);
  };
  // The kind of the object that `settle` gave last.
  let kind = OBJECT;
  // This function gives the tag of a Date or a RegExp. It opens a Map or a Set and gives it. It gives undefined for each other object.
  // It tests the internal slot of each type. Thus a value from another realm gets its tag, and an object with only the name of a type does not.
  const tagOf = (o: object): string | object | undefined => {
    const brand = brandOf(o);
    if (brand === "Date" && hasSlot(Date.prototype.getTime, o)) return `Date(${Date.prototype.getTime.call(o)})`;
    if (brand === "RegExp" && hasSlot(sourceOf, o)) return `RegExp(${text(RegExp.prototype.toString.call(o))})`;
    const map = brand === "Map" && hasSlot(Map.prototype.has, o);
    if (!map && !(brand === "Set" && hasSlot(Set.prototype.has, o))) return undefined;
    enter(o);
    kind = map ? MAP : SET;
    return o;
  };
  // This function gives the text of the TypeError for an object that keeps its content out of its own keys.
  const lost = (brand: string): string => {
    const fix = !typed && tagged.has(brand) ? 'Use the option tags: "typed", or give the object a method toJSON.' : "Give the object a method toJSON.";
    return `the type ${brand} has no JSON form. JSON.stringify keeps only its own keys, so two of them with other contents can get the same hash. ${fix}`;
  };
  // This function gives the text of a value that is not an object.
  const scalar = (v: unknown): string => {
    if (v === undefined || v === null) return "null";
    switch (typeof v) {
      case "boolean":
        return v ? "true" : "false";
      case "number":
        // For a finite number, String gives the text of JSON.stringify, with less work.
        if (Number.isFinite(v)) return String(v);
        return jcs ? fail(RangeError, `${String(v)} is not a JSON number.`) : "null";
      case "string":
        return text(v);
      case "bigint":
        return bigint === "suffix" ? `${v}n` : fail(TypeError, `the bigint ${v}n has no JSON form. Use the option bigint: "suffix" for a key.`);
      default:
        return fail(TypeError, `a ${typeof v} has no JSON form.`);
    }
  };
  // This function gives the text of a value with no items, or it opens the object whose items `write` reads and sets `kind`.
  const settle = (value: object, key: string | number): string | object => {
    let o = value;
    if (typed) {
      const tag = tagOf(o);
      if (tag !== undefined) return tag;
    }
    if (typeof (o as { toJSON?: unknown }).toJSON === "function") {
      const v = (o as { toJSON(key: string): unknown }).toJSON(String(key));
      if (v === null || typeof v !== "object") return scalar(v);
      o = v;
      // A method toJSON can give a Map or a Set. With tags, it gets its tag.
      if (typed) {
        const tag = tagOf(o);
        if (tag !== undefined) return tag;
      }
    }
    // The brand comes from Object.prototype.toString, as in brandOf. A plain object and an array do not need the slice or unboxed.
    // The prototype does not decide the brand: a Date with the prototype Object.prototype still has the brand Date.
    const toStringTag = Object.prototype.toString.call(o);
    let brand: string;
    if (toStringTag === "[object Object]") brand = "Object";
    else if (toStringTag === "[object Array]") brand = "Array";
    else {
      brand = toStringTag.slice(8, -1);
      const primitive = unboxed(o, brand);
      if (primitive !== o) return scalar(primitive);
    }
    // The checks come in the order of version 0.2.3. Thus a proxy gets the same calls of its traps and the same errors.
    let isArray = false;
    const checked = brand !== "Object" && brand !== "Arguments";
    if (checked) {
      isArray = Array.isArray(o);
      if (!isArray && typedArrayName.call(o) === undefined) fail(TypeError, lost(brand));
    }
    enter(o);
    if (!checked) isArray = Array.isArray(o);
    kind = isArray ? ARRAY : OBJECT;
    return o;
  };
  const write = (v: unknown, key: string | number): string => {
    if (v === null || typeof v !== "object") return scalar(v);
    const o = settle(v, key);
    if (typeof o === "string") return o;
    const own = kind;
    if (deep.size > RECURSION - SHALLOW) return writeOpen(o, own);
    let out: string;
    // The key of the current item.
    let at: string | number = 0;
    try {
      if (own === ARRAY) {
        // The loop reads each index. The method `map` skips a hole, and it calls the constructor of a subclass.
        // The join makes one flat string. A string that grows by `+=` keeps each of its parts in memory, and it is slower.
        const list = o as unknown[];
        const { length } = list;
        const items: string[] = [];
        for (let i = 0; i < length; i++) {
          at = i;
          items.push(write(list[i], i));
        }
        out = `[${items.join(",")}]`;
      } else if (own !== OBJECT) {
        const f = frameOf(o, own);
        for (; f.i < f.count; f.i++) {
          at = placeIn(f);
          f.parts!.push(write((f.items as unknown[])[f.i], ""));
        }
        out = closed(f);
      } else {
        const r = o as Record<string, unknown>;
        const keys = keysOf(r);
        out = "{";
        for (let i = 0; i < keys.length; i++) {
          const k = keys[i]!;
          at = k;
          out += `${i === 0 ? "" : ","}${text(k, true)}:${write(r[k], k)}`;
        }
        out += "}";
      }
    } catch (e) {
      throw leaves(e, at);
    }
    leave(o);
    return out;
  };
  // This function writes an open object with a list of the open objects in place of recursion. Thus a deep value cannot fill the stack.
  const writeOpen = (first: object, firstKind: number): string => {
    const frames: Frame[] = [frameOf(first, firstKind)];
    try {
      return writeFrames(frames);
    } catch (e) {
      for (let i = frames.length - 1; i >= 0; i--) leaves(e, frames[i]!.keys?.[frames[i]!.i] ?? placeIn(frames[i]!));
      throw e;
    }
  };
  const writeFrames = (frames: Frame[]): string => {
    for (;;) {
      const f = frames[frames.length - 1]!;
      let done: string;
      if (f.i < f.count) {
        const { i } = f;
        const k = f.keys?.[i];
        if (i > 0) f.out += ",";
        if (k !== undefined) f.out += `${text(k, true)}:`;
        const v = (f.items as Record<string | number, unknown>)[k ?? i];
        const o = v === null || typeof v !== "object" ? scalar(v) : settle(v, k ?? (f.kind === ARRAY ? i : ""));
        if (typeof o !== "string") {
          frames.push(frameOf(o, kind));
          continue;
        }
        done = o;
      } else {
        frames.pop();
        leave(f.o);
        done = closed(f);
        if (frames.length === 0) return done;
      }
      const up = frames[frames.length - 1]!;
      if (up.parts === undefined) up.out += done;
      else up.parts.push(done);
      up.i++;
    }
  };
  try {
    return write(value, "");
  } catch (e) {
    if (fault === undefined || e !== fault) throw e;
    throw new fault.Type(`canonicalJson: ${fault.problem}${placeOf(fault.keys)}`);
  }
}

/** A value with no canonical form, on its way out of `canonicalJson`. */
interface Fault {
  readonly Type: typeof RangeError | typeof TypeError;
  readonly problem: string;
  /** This is true for a bad key, until the fault leaves the object of the key. */
  ofKey: boolean;
  /** The keys of the open objects, from the object of the value to the root. */
  readonly keys: (string | number)[];
}

/** The kinds of the objects whose items `canonicalJson` writes. */
const OBJECT = 0;
const ARRAY = 1;
const MAP = 2;
const SET = 3;

/** The count of open objects that `canonicalJson` keeps in an array. A set keeps the others. */
const SHALLOW = 32;

/** Up to this count of open objects, `canonicalJson` uses recursion, which is faster. The stack of each platform holds more objects. */
const RECURSION = 256;

/** The largest count of characters of a place in an error. */
const PLACE_LENGTH = 200;

/** An open object of `writeOpen`. */
interface Frame {
  readonly o: object;
  readonly kind: number;
  /** The object that gives the items. For a `Map` or a `Set`, it is the list of the keys and values, or of the items. Else it is `o`. */
  readonly items: object;
  /** The keys of an object, in their order. For each other kind, it is `undefined`, and an item has its index. */
  readonly keys: readonly string[] | undefined;
  readonly count: number;
  /** The index of the current item. */
  i: number;
  /** The text of the items of an object or an array. */
  out: string;
  /** The texts of the items of a `Map` or a `Set`. */
  readonly parts: string[] | undefined;
}

/** This function gives the frame of an open object, before its first item. */
function frameOf(o: object, kind: number): Frame {
  if (kind === MAP || kind === SET) {
    const items: unknown[] = kind === MAP ? [...(Map.prototype.entries.call(o) as Iterable<[unknown, unknown]>)].flat() : [...(Set.prototype.values.call(o) as Iterable<unknown>)];
    return { o, kind, items, keys: undefined, count: items.length, i: 0, out: "", parts: [] };
  }
  const keys = kind === OBJECT ? keysOf(o as Record<string, unknown>) : undefined;
  return { o, kind, items: o, keys, count: keys === undefined ? (o as unknown[]).length : keys.length, i: 0, out: "", parts: undefined };
}

/** This function gives the place of the current item in an open object with no keys. A key and a value of a `Map` have the place of their entry. */
function placeIn(f: Frame): number {
  return f.kind === MAP ? f.i >> 1 : f.i;
}

/** This function gives the text of an object whose items all have a text. */
function closed(f: Frame): string {
  if (f.kind === OBJECT) return `{${f.out}}`;
  if (f.kind === ARRAY) return `[${f.out}]`;
  let parts = f.parts!;
  if (f.kind === MAP) parts = Array.from({ length: parts.length / 2 }, (_, i) => `[${parts[2 * i]},${parts[2 * i + 1]}]`);
  return `${f.kind === MAP ? "Map" : "Set"}(${parts.sort().join(",")})`;
}

/**
 * This function gives the keys of an object whose value is not `undefined`, in the order of the form.
 * The keys get the same reads as in version 0.2.3: one read for this filter, and one read for the text, in the sorted order.
 */
function keysOf(r: Record<string, unknown>): string[] {
  const keys = Object.keys(r);
  let n = 0;
  for (let i = 0; i < keys.length; i++) {
    const k = keys[i]!;
    if (r[k] !== undefined) keys[n++] = k;
  }
  keys.length = n;
  sortKeys(keys);
  return keys;
}

/** This function gives the end of an error: the place of a value as a JSON Pointer (RFC 6901), or nothing for the root. A long place loses its middle. */
function placeOf(keys: readonly (string | number)[]): string {
  if (keys.length === 0) return "";
  const pointer = keys.map((key) => `/${String(key).replaceAll("~", "~0").replaceAll("/", "~1")}`).reverse().join("");
  const half = PLACE_LENGTH / 2;
  return ` The place is ${JSON.stringify(pointer.length > PLACE_LENGTH ? `${pointer.slice(0, half)}...${pointer.slice(-half)}` : pointer)}.`;
}

/** This function gives the content hash of a value: `sha256Hex(canonicalJson(value, options))`. */
export function canonicalHash(value: unknown, options?: CanonicalOptions): string {
  return sha256Hex(canonicalJson(value, options));
}
