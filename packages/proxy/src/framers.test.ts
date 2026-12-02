import { describe, expect, it } from "vitest";
import {
  type Framer,
  WEBSOCKET_OPCODES,
  encodeWebSocketFrame,
  httpFramers,
  readHttpHead,
  readWebSocketFrame,
  tcpFramers,
  webSocketFrameLength,
  webSocketFramer,
} from "./framers.ts";

const text = (value: string): Uint8Array => new TextEncoder().encode(value);
const show = (frames: readonly Uint8Array[]): string[] => frames.map((frame) => new TextDecoder("latin1").decode(frame));
const join = (frames: readonly Uint8Array[]): string => show(frames).join("");

/** This function pushes the bytes in reads of `size` bytes, and gives each frame. */
const feed = (framer: Framer, bytes: Uint8Array, size: number): Uint8Array[] => {
  const out: Uint8Array[] = [];
  for (let at = 0; at < bytes.length; at += size) out.push(...framer.push(bytes.subarray(at, at + size)));
  return [...out, ...framer.end()];
};

/** This function makes a WebSocket frame with a payload of `length` bytes. */
const wsFrame = (length: number, masked: boolean): Uint8Array => {
  const head = length < 126 ? [0x82, length] : length < 65_536 ? [0x82, 126, length >> 8, length & 0xff] : [0x82, 127, 0, 0, 0, 0, length >>> 24, (length >> 16) & 0xff, (length >> 8) & 0xff, length & 0xff];
  if (masked) head[1] = (head[1] as number) | 0x80;
  const out = new Uint8Array(head.length + (masked ? 4 : 0) + length);
  out.set(head, 0);
  out.fill(7, head.length);
  return out;
};

describe("the TCP framer", () => {
  it("gives each read as one frame", () => {
    const { up } = tcpFramers();
    expect(show(up.push(text("abc")))).toEqual(["abc"]);
    expect(up.push(new Uint8Array(0))).toEqual([]);
    expect(up.end()).toEqual([]);
  });
});

describe("the WebSocket framer", () => {
  it("reads the three forms of the length, with and without a mask", () => {
    expect(webSocketFrameLength(wsFrame(5, false))).toBe(7);
    expect(webSocketFrameLength(wsFrame(5, true))).toBe(11);
    expect(webSocketFrameLength(wsFrame(300, false))).toBe(304);
    expect(webSocketFrameLength(wsFrame(70_000, true))).toBe(70_014);
    expect(webSocketFrameLength(new Uint8Array([0x82]))).toBeUndefined();
    expect(webSocketFrameLength(new Uint8Array([0x82, 126, 1]))).toBeUndefined();
    expect(webSocketFrameLength(new Uint8Array([0x82, 127, 0xff, 0, 0, 0, 0, 0, 0, 0]))).toBeNull();
  });

  it("gives each frame whole, for each size of read", () => {
    const frames = [wsFrame(3, true), wsFrame(200, false), wsFrame(0, false), wsFrame(70_000, false)];
    const stream = new Uint8Array(frames.reduce((sum, frame) => sum + frame.length, 0));
    let at = 0;
    for (const frame of frames) {
      stream.set(frame, at);
      at += frame.length;
    }
    for (const size of [1, 2, 3, 7, 100, 100_000]) {
      const out = feed(webSocketFramer(), stream, size);
      expect(out.map((frame) => frame.length)).toEqual(frames.map((frame) => frame.length));
    }
  });

  it("gives each read as one frame after a length that it cannot read, and keeps each byte", () => {
    const framer = webSocketFramer();
    const bad = new Uint8Array([0x82, 127, 0xff, 0, 0, 0, 0, 0, 0, 0, 1, 2]);
    expect(framer.push(bad)).toEqual([bad]);
    expect(framer.push(new Uint8Array([9]))).toEqual([new Uint8Array([9])]);
  });
});

describe("the WebSocket frame codec", () => {
  const hello = text("Hello");
  const bytes = (...values: number[]): Uint8Array => new Uint8Array(values);

  it("reads and writes the examples of RFC 6455, section 5.7", () => {
    const unmasked = bytes(0x81, 0x05, 0x48, 0x65, 0x6c, 0x6c, 0x6f);
    const masked = bytes(0x81, 0x85, 0x37, 0xfa, 0x21, 0x3d, 0x7f, 0x9f, 0x4d, 0x51, 0x58);
    const key = bytes(0x37, 0xfa, 0x21, 0x3d);
    expect(encodeWebSocketFrame({ opcode: WEBSOCKET_OPCODES.text, payload: hello })).toEqual(unmasked);
    expect(encodeWebSocketFrame({ opcode: WEBSOCKET_OPCODES.text, payload: hello, mask: key })).toEqual(masked);
    expect(readWebSocketFrame(unmasked)).toEqual({ frame: { fin: true, rsv: 0, opcode: 1, mask: undefined, payload: hello }, length: 7 });
    expect(readWebSocketFrame(masked)).toEqual({ frame: { fin: true, rsv: 0, opcode: 1, mask: key, payload: hello }, length: 11 });
    const first = readWebSocketFrame(bytes(0x01, 0x03, 0x48, 0x65, 0x6c));
    const last = readWebSocketFrame(bytes(0x80, 0x02, 0x6c, 0x6f));
    expect([first?.frame.fin, first?.frame.opcode, last?.frame.fin, last?.frame.opcode]).toEqual([false, 1, true, 0]);
    expect(encodeWebSocketFrame({ opcode: WEBSOCKET_OPCODES.ping, payload: hello })).toEqual(bytes(0x89, 0x05, 0x48, 0x65, 0x6c, 0x6c, 0x6f));
    expect(encodeWebSocketFrame({ opcode: WEBSOCKET_OPCODES.binary, payload: new Uint8Array(256) }).subarray(0, 4)).toEqual(bytes(0x82, 0x7e, 0x01, 0x00));
    expect(encodeWebSocketFrame({ opcode: WEBSOCKET_OPCODES.binary, payload: new Uint8Array(65_536) }).subarray(0, 10)).toEqual(bytes(0x82, 0x7f, 0, 0, 0, 0, 0, 1, 0, 0));
  });

  it("gives back each frame that it writes, for each form of the length, the bits and the mask", () => {
    const key = bytes(1, 2, 3, 250);
    for (const size of [0, 1, 125, 126, 65_535, 65_536, 70_000]) {
      const payload = Uint8Array.from({ length: size }, (_, index) => (index * 31) & 0xff);
      for (const mask of [undefined, key]) {
        for (const [fin, rsv, opcode] of [[true, 0, 2], [false, 5, 0], [true, 7, 15]] as const) {
          const written = encodeWebSocketFrame({ fin, rsv, opcode, mask, payload });
          expect(webSocketFrameLength(written)).toBe(written.length);
          expect(readWebSocketFrame(written)).toEqual({ frame: { fin, rsv, opcode, mask, payload }, length: written.length });
        }
      }
    }
  });

  it("gives undefined for a part of a frame, reads only the first frame, changes no input, and refuses bad input", () => {
    const frame = encodeWebSocketFrame({ opcode: WEBSOCKET_OPCODES.text, payload: hello, mask: bytes(9, 9, 9, 9) });
    for (let cut = 0; cut < frame.length; cut += 1) expect(readWebSocketFrame(frame.subarray(0, cut))).toBeUndefined();
    const two = new Uint8Array([...frame, ...encodeWebSocketFrame({ opcode: WEBSOCKET_OPCODES.close })]);
    expect(readWebSocketFrame(two)?.length).toBe(frame.length);
    expect(readWebSocketFrame(bytes(0x82, 127, 0xff, 0, 0, 0, 0, 0, 0, 0))).toBeNull();
    const input = Buffer.from(frame);
    const read = readWebSocketFrame(input);
    expect(input).toEqual(Buffer.from(frame));
    expect(Object.getPrototypeOf(read?.frame.payload)).toBe(Uint8Array.prototype);
    expect(read?.frame.payload).toEqual(hello);
    expect(() => encodeWebSocketFrame({ opcode: 16 })).toThrow(RangeError);
    expect(() => encodeWebSocketFrame({ opcode: 1, rsv: 8 })).toThrow(RangeError);
    expect(() => encodeWebSocketFrame({ opcode: 1, mask: bytes(1, 2, 3) })).toThrow(RangeError);
  });
});

describe("the HTTP framers", () => {
  it("read the start line and the fields of a head", () => {
    expect(readHttpHead(text("GET /a HTTP/1.1\r\nHost: x\r\nAccept: a\r\naccept: b\r\n\r\n"))).toEqual({
      method: "GET",
      status: null,
      fields: new Map([
        ["host", "x"],
        ["accept", "a, b"],
      ]),
    });
    expect(readHttpHead(text("HTTP/1.1 204 No Content\r\n\r\n"))?.status).toBe(204);
    expect(readHttpHead(text("hello\r\n\r\n"))).toBeUndefined();
    expect(readHttpHead(text("GET / HTTP/1.1\r\nno colon\r\n\r\n"))).toBeUndefined();
  });

  it("give the head, each read of a body with a length, and each chunk", () => {
    const up = text("POST /a HTTP/1.1\r\nContent-Length: 5\r\n\r\nhelloGET /b HTTP/1.1\r\n\r\n");
    expect(show(feed(httpFramers().up, up, 1000))).toEqual(["POST /a HTTP/1.1\r\nContent-Length: 5\r\n\r\n", "hello", "GET /b HTTP/1.1\r\n\r\n"]);
    const chunked = "HTTP/1.1 200 OK\r\nTransfer-Encoding: chunked\r\n\r\n";
    const body = ["5;x=1\r\nhello\r\n", "3\r\nabc\r\n", "0\r\nTrailer: t\r\n\r\n"];
    const stream = text(chunked + body.join("") + "HTTP/1.1 304 Not Modified\r\n\r\n");
    for (const size of [1, 4, 1000]) {
      const pair = httpFramers();
      pair.up.push(text("GET / HTTP/1.1\r\n\r\nGET / HTTP/1.1\r\n\r\n"));
      expect(show(feed(pair.down, stream, size))).toEqual([chunked, ...body, "HTTP/1.1 304 Not Modified\r\n\r\n"]);
    }
  });

  it("give no body to a HEAD, a 204, a 304 or a 1xx, and read a body until the close with no length", () => {
    const pair = httpFramers();
    pair.up.push(text("HEAD / HTTP/1.1\r\n\r\nGET / HTTP/1.1\r\n\r\n"));
    const down = "HTTP/1.1 200 OK\r\nContent-Length: 9\r\n\r\nHTTP/1.1 100 Continue\r\n\r\nHTTP/1.1 200 OK\r\n\r\nrest of it";
    expect(show(feed(pair.down, text(down), 1000))).toEqual(["HTTP/1.1 200 OK\r\nContent-Length: 9\r\n\r\n", "HTTP/1.1 100 Continue\r\n\r\n", "HTTP/1.1 200 OK\r\n\r\n", "rest of it"]);
  });

  it("switch to WebSocket frames after a 101 to an upgrade", () => {
    const pair = httpFramers();
    const request = "GET /ws HTTP/1.1\r\nConnection: keep-alive, Upgrade\r\nUpgrade: websocket\r\n\r\n";
    expect(show(pair.up.push(text(request)))).toEqual([request]);
    const response = text("HTTP/1.1 101 Switching Protocols\r\nConnection: Upgrade\r\nUpgrade: websocket\r\n\r\n");
    const first = wsFrame(4, false);
    const both = new Uint8Array(response.length + first.length);
    both.set(response, 0);
    both.set(first, response.length);
    expect(pair.down.push(both).map((frame) => frame.length)).toEqual([response.length, first.length]);
    expect(feed(pair.up, new Uint8Array([...wsFrame(2, true), ...wsFrame(3, true)]), 3).map((frame) => frame.length)).toEqual([8, 9]);
  });

  it("give each read as one frame after bytes that are not HTTP, and keep each byte", () => {
    const framer = httpFramers().up;
    const bytes = text("\x16\x03\x01 not http\r\n\r\nmore");
    expect(join(feed(framer, bytes, 4))).toBe("\x16\x03\x01 not http\r\n\r\nmore");
  });

  it("hold no byte of a stream that cannot be HTTP: each push gives its bytes at once, in each direction", () => {
    // An MQTT CONNECT and its CONNACK: the proxy held the CONNACK until the close, and the client timed out.
    const mqtt = { up: new Uint8Array([0x10, 0x1b, 0x00, 0x04, 0x4d, 0x51, 0x54, 0x54, 0x05]), down: new Uint8Array([0x20, 0x03, 0x00, 0x00, 0x00]) };
    for (const direction of ["up", "down"] as const) {
      const pair = httpFramers();
      expect(pair[direction].push(mqtt[direction]).map((frame) => [...frame])).toEqual([[...mqtt[direction]]]);
    }
    const responseStart = "HTTP/1.";
    for (let first = 0; first < 256; first += 1) {
      const bytes = new Uint8Array([first, 0x51, 0x00, 0x20, 0x0d, 0x0a, 0x7f]);
      for (const direction of ["up", "down"] as const) {
        const http = direction === "down" ? first === responseStart.charCodeAt(0) : /[!#$%&'*+.^_`|~0-9A-Za-z-]/.test(String.fromCharCode(first));
        if (http) continue;
        for (const size of [1, 2, 7]) {
          const framer = httpFramers()[direction];
          for (let at = 0; at < bytes.length; at += size) {
            const part = bytes.subarray(at, at + size);
            expect(framer.push(part).reduce((sum, frame) => sum + frame.length, 0), `${direction} ${first} ${size} ${at}`).toBe(part.length);
          }
          expect(framer.end()).toEqual([]);
        }
      }
    }
  });

  it("wait for the rest of a head that can still be HTTP", () => {
    const pair = httpFramers();
    expect(pair.up.push(text("GE"))).toEqual([]);
    expect(pair.up.push(text("T /a HTTP/1.1\r\n"))).toEqual([]);
    expect(show(pair.up.push(text("\r\n")))).toEqual(["GET /a HTTP/1.1\r\n\r\n"]);
    expect(pair.down.push(text("HTTP/"))).toEqual([]);
    expect(show(pair.down.push(text("1.1 204 No Content\r\n\r\n")))).toEqual(["HTTP/1.1 204 No Content\r\n\r\n"]);
    expect(show(httpFramers().down.push(text("HTTP/2 ")))).toEqual(["HTTP/2 "]);
    expect(show(httpFramers().up.push(text(" GET")))).toEqual([" GET"]);
  });
});
