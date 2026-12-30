/**
 * The content hash of a document: SHA-256 of a string or of bytes, and a canonical JSON form of a value.
 *
 * The hash is the same on each platform. On Node, `sha256Hex` of UTF-8 input or of bytes uses `node:crypto` for speed.
 * `createSha256()` hashes bytes that come in parts, for example the chunks of a file upload. Its digest is the digest of all the bytes.
 * It reads the same bytes as the portable code. The portable code runs in browsers and for the input `"wtf8"`.
 * `canonicalHash(value)` is `sha256Hex(canonicalJson(value))`: equal values give equal hashes, also when their keys have another order.
 */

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

/**
 * This function writes the bytes of a string into `out` and gives the count of the bytes. With no `out`, it only counts.
 * It reads the UTF-16 code units, so it makes no string for each character.
 */
function writeBytes(text: string, wtf8: boolean, out?: Uint8Array): number {
  let n = 0;
  for (let i = 0; i < text.length; i++) {
    let c = text.charCodeAt(i);
    if (c >= 0xd800 && c < 0xe000) {
      const low = i + 1 < text.length ? text.charCodeAt(i + 1) : 0;
      if (c < 0xdc00 && low >= 0xdc00 && low < 0xe000) {
        c = 0x10000 + ((c - 0xd800) << 10) + (low - 0xdc00);
        i++;
      } else if (!wtf8) c = 0xfffd;
    }
    if (c < 0x80) {
      if (out !== undefined) out[n] = c;
      n += 1;
    } else if (c < 0x800) {
      if (out !== undefined) {
        out[n] = 0xc0 | (c >> 6);
        out[n + 1] = 0x80 | (c & 63);
      }
      n += 2;
    } else if (c < 0x10000) {
      if (out !== undefined) {
        out[n] = 0xe0 | (c >> 12);
        out[n + 1] = 0x80 | ((c >> 6) & 63);
        out[n + 2] = 0x80 | (c & 63);
      }
      n += 3;
    } else {
      if (out !== undefined) {
        out[n] = 0xf0 | (c >> 18);
        out[n + 1] = 0x80 | ((c >> 12) & 63);
        out[n + 2] = 0x80 | ((c >> 6) & 63);
        out[n + 3] = 0x80 | (c & 63);
      }
      n += 4;
    }
  }
  return n;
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
 * On Node, the input `"utf8"` and bytes go through `node:crypto`. Node writes a lone surrogate as the bytes of U+FFFD, as `TextEncoder`
 * does, so the hash is the hash of the portable code.
 */
export function sha256Hex(value: string | Uint8Array, options?: Sha256Options): string {
  const input = options?.input ?? "utf8";
  if (input !== "utf8" && input !== "wtf8") throw new RangeError(`sha256Hex: input is "utf8" or "wtf8", not ${String(input)}.`);
  if (typeof value !== "string") return createSha256().update(value).digest();
  const text = value;
  const wtf8 = input === "wtf8";
  if (!wtf8) {
    const crypto = builtinCrypto();
    if (crypto !== null) return crypto.createHash("sha256").update(text, "utf8").digest("hex");
  }
  return portableSha256(text, wtf8);
}

/** This function gives the SHA-256 digest of the bytes of a string with no API of the platform. */
function portableSha256(text: string, wtf8: boolean): string {
  // The bytes go straight into the padded buffer, so the digest makes one array, not a list of the bytes and a copy.
  const length = writeBytes(text, wtf8);
  const bits = length * 8;
  const total = Math.ceil((length + 9) / 64) * 64;
  const data = new Uint8Array(total);
  writeBytes(text, wtf8, data);
  data[length] = 0x80;
  const view = new DataView(data.buffer);
  view.setUint32(total - 8, Math.floor(bits / 0x100000000));
  view.setUint32(total - 4, bits >>> 0);
  const h = Uint32Array.from(IV);
  const w = new Uint32Array(64);
  for (let off = 0; off < total; off += 64) compressBlock(h, w, view, off);
  return hexOf(h);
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

/** This function causes a `TypeError` for a value that is not a `Uint8Array`. A `Buffer` and a value from another realm pass. */
function checkBytes(bytes: unknown): asserts bytes is Uint8Array {
  if (typedArrayName.call(bytes as object) !== "Uint8Array") {
    throw new TypeError(`createSha256: the bytes are a Uint8Array, not ${bytes === null ? "null" : typeof bytes === "object" ? brandOf(bytes) : typeof bytes}.`);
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
      checkBytes(bytes);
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
      checkBytes(bytes);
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
 * - A boxed `Number`, `String`, `Boolean` or `BigInt` gives the form of its primitive value, as in `JSON.stringify`.
 * - A plain object, an array, an `arguments` object and a typed array give the form of their own enumerable keys.
 * - Each other object causes a `TypeError`, because `JSON.stringify` writes it as `{}` and loses its content.
 *   Examples are a `Map`, a `Set`, a `RegExp`, an `Error`, a `WeakMap` and a `Promise`.
 * - A function, a symbol and a cycle cause a `TypeError`.
 * - With the option `tags: "typed"`, a `Date`, a `RegExp`, a `Map` and a `Set` get a tag with their value. The option has the forms.
 *
 * The type of an object comes from `Object.prototype.toString` and from its internal slots. Thus a value from another realm gets the same form.
 * An object with its own `Symbol.toStringTag` needs a method `toJSON`. The form does not see private fields.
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
  // The open objects are the objects on the path from the value to the current object. An object on the path again is a cycle.
  // The first objects of the path are in an array, so that a plain object needs no hash of its identity. The deep part is in a set.
  const path: object[] = [];
  const deep = new Set<object>();
  const enter = (o: object): void => {
    for (let i = 0; i < path.length; i++) if (path[i] === o) throw new TypeError("canonicalJson: the value has a cycle.");
    if (deep.size > 0 && deep.has(o)) throw new TypeError("canonicalJson: the value has a cycle.");
    if (path.length < 32) path.push(o);
    else deep.add(o);
  };
  // The objects leave in the reverse order of their entry. Thus the last object is in the set when the set is not empty.
  const leave = (o: object): void => {
    if (deep.size > 0) deep.delete(o);
    else path.pop();
  };
  const text = (s: string): string => {
    if (jcs && !(s as string & { isWellFormed(): boolean }).isWellFormed()) throw new RangeError(`canonicalJson: the string ${JSON.stringify(s)} has a lone surrogate, which RFC 8785 does not allow.`);
    return JSON.stringify(s);
  };
  // This function gives the tag of a Date, a RegExp, a Map or a Set, and undefined for each other object.
  // It tests the internal slot of each type. Thus a value from another realm gets its tag, and an object with only the name of a type does not.
  const tagOf = (o: object): string | undefined => {
    const brand = brandOf(o);
    if (brand === "Date" && hasSlot(Date.prototype.getTime, o)) return `Date(${Date.prototype.getTime.call(o)})`;
    if (brand === "RegExp" && hasSlot(sourceOf, o)) return `RegExp(${text(RegExp.prototype.toString.call(o))})`;
    const map = brand === "Map" && hasSlot(Map.prototype.has, o);
    if (!map && !(brand === "Set" && hasSlot(Set.prototype.has, o))) return undefined;
    enter(o);
    const parts: string[] = [];
    if (map) for (const [k, item] of Map.prototype.entries.call(o) as Iterable<[unknown, unknown]>) parts.push(`[${write(k, "")},${write(item, "")}]`);
    else for (const item of Set.prototype.values.call(o) as Iterable<unknown>) parts.push(write(item, ""));
    leave(o);
    return `${map ? "Map" : "Set"}(${parts.sort().join(",")})`;
  };
  // This function gives the text of the TypeError for an object that keeps its content out of its own keys.
  const lost = (brand: string): string => {
    const fix = !typed && tagged.has(brand) ? 'Use the option tags: "typed", or give the object a method toJSON.' : "Give the object a method toJSON.";
    return `canonicalJson: the type ${brand} has no JSON form. JSON.stringify keeps only its own keys, so two of them with other contents can get the same hash. ${fix}`;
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
        if (jcs) throw new RangeError(`canonicalJson: ${String(v)} is not a JSON number.`);
        return "null";
      case "string":
        return text(v);
      case "bigint":
        if (bigint === "suffix") return `${v}n`;
        throw new TypeError(`canonicalJson: the bigint ${v}n has no JSON form. Use the option bigint: "suffix" for a key.`);
      default:
        throw new TypeError(`canonicalJson: a ${typeof v} has no JSON form.`);
    }
  };
  const write = (v: unknown, key: string): string => {
    let isObj = v !== null && typeof v === "object";
    if (isObj) {
      if (typed) {
        const tag = tagOf(v as object);
        if (tag !== undefined) return tag;
      }
      if (typeof (v as { toJSON?: unknown }).toJSON === "function") {
        v = (v as { toJSON(key: string): unknown }).toJSON(key);
        isObj = v !== null && typeof v === "object";
        // A method toJSON can give a Map or a Set. With tags, it gets its tag.
        if (typed && isObj) {
          const tag = tagOf(v as object);
          if (tag !== undefined) return tag;
        }
      }
    }
    if (!isObj) return scalar(v);
    const o = v as object;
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
      if (!isArray && typedArrayName.call(o) === undefined) throw new TypeError(lost(brand));
    }
    enter(o);
    if (!checked) isArray = Array.isArray(o);
    let out: string;
    if (isArray) {
      // The loop reads each index. The method `map` skips a hole, and it calls the constructor of a subclass.
      const list = o as unknown[];
      const { length } = list;
      out = "[";
      for (let i = 0; i < length; i++) out += `${i === 0 ? "" : ","}${write(list[i], String(i))}`;
      out += "]";
    } else {
      // The keys get the same reads as in version 0.2.3: one read for the filter, and one read for the text, in the sorted order.
      const r = o as Record<string, unknown>;
      const keys = Object.keys(r);
      let n = 0;
      for (let i = 0; i < keys.length; i++) {
        const k = keys[i]!;
        if (r[k] !== undefined) keys[n++] = k;
      }
      keys.length = n;
      sortKeys(keys);
      out = "{";
      for (let i = 0; i < n; i++) {
        const k = keys[i]!;
        out += `${i === 0 ? "" : ","}${text(k)}:${write(r[k], k)}`;
      }
      out += "}";
    }
    leave(o);
    return out;
  };
  return write(value, "");
}

/** This function gives the content hash of a value: `sha256Hex(canonicalJson(value, options))`. */
export function canonicalHash(value: unknown, options?: CanonicalOptions): string {
  return sha256Hex(canonicalJson(value, options));
}
