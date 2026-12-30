// The one encoder of a string to the bytes that `fnv1a32` and `sha256Hex` read. It uses no API of the platform.

/**
 * This function gives the bytes of a string: UTF-8, or WTF-8 when `wtf8` is true. In UTF-8, a lone surrogate becomes the bytes of U+FFFD.
 * In WTF-8, it becomes its own 3 bytes. The function reads the UTF-16 code units, so it makes no string for each character.
 */
export function bytesOf(text: string, wtf8: boolean): Uint8Array {
  // A code unit gives 3 bytes at most, because a pair of surrogates gives 4.
  const out = new Uint8Array(3 * text.length);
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
    if (c < 0x80) out[n++] = c;
    else {
      if (c < 0x800) out[n++] = 0xc0 | (c >> 6);
      else {
        if (c < 0x10000) out[n++] = 0xe0 | (c >> 12);
        else {
          out[n++] = 0xf0 | (c >> 18);
          out[n++] = 0x80 | ((c >> 12) & 63);
        }
        out[n++] = 0x80 | ((c >> 6) & 63);
      }
      out[n++] = 0x80 | (c & 63);
    }
  }
  return out.subarray(0, n);
}
