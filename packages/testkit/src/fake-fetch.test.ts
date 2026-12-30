import { describe, expect, expectTypeOf, it } from "vitest";
import { type FakeFetch, fakeFetch } from "./fake-fetch.ts";

const URL_A = "https://example.com/a";

describe("fakeFetch", () => {
  it("gives one answer to each call, with a body that each call can read", async () => {
    for (const { fetch, calls } of [fakeFetch({ body: { ok: true } }), fakeFetch(Response.json({ ok: true }))]) {
      for (const url of [URL_A, "https://example.com/b"]) {
        const response = await fetch(url);
        expect(response.status).toBe(200);
        expect(response.headers.get("content-type")).toBe("application/json");
        expect(await response.json()).toEqual({ ok: true });
      }
      expect(calls.map((call) => call.url)).toEqual([URL_A, "https://example.com/b"]);
    }
  });

  it("gives the answers of a list in their sequence, also to calls at the same time", async () => {
    const { fetch, left } = fakeFetch([{ status: 503, headers: { "retry-after": "1" } }, { body: "text" }, () => Promise.resolve({ status: 204, body: "" })]);
    expect(left()).toBe(3);
    const responses = await Promise.all([fetch(URL_A, { method: "post", body: new Blob(["a slow body"]) }), fetch(URL_A), fetch(URL_A)]);
    expect(responses.map((response) => response.status)).toEqual([503, 200, 204]);
    expect(responses[0]?.headers.get("retry-after")).toBe("1");
    expect(await responses[1]?.text()).toBe("text");
    expect(left()).toBe(0);
  });

  it("rejects a call after the end of the list and keeps it, so a retry loop does not hide it", async () => {
    const { fetch, unanswered, left } = fakeFetch([{ status: 500 }]);
    await fetch(URL_A);
    expect(unanswered).toEqual([]);
    await expect(fetch(URL_A, { method: "delete" })).rejects.toThrow(`the list has 1 answers, and call 2 is DELETE ${URL_A}`);
    expect(unanswered.map((call) => call.method)).toEqual(["DELETE"]);
    expect(left()).toBe(0);
  });

  it("repeats the last answer only with repeatLast", async () => {
    const { fetch, unanswered } = fakeFetch([{ status: 500 }, { status: 200 }], { repeatLast: true });
    const statuses: number[] = [];
    for (let call = 0; call < 4; call += 1) statuses.push((await fetch(URL_A)).status);
    expect(statuses).toEqual([500, 200, 200, 200]);
    expect(unanswered).toEqual([]);
    expect(() => fakeFetch([], { repeatLast: true })).toThrow(RangeError);
  });

  it("gives the call and its number to a function, for an answer by URL or by header", async () => {
    const { fetch } = fakeFetch((call, index) => (call.headers["if-none-match"] === "v1" ? { status: 304 } : { body: { url: call.url, index } }));
    expect(await (await fetch(new URL(URL_A))).json()).toEqual({ url: URL_A, index: 0 });
    expect((await fetch(URL_A, { headers: { "If-None-Match": "v1" } })).status).toBe(304);
  });

  it("rejects with an error of the script, as a network fault does", async () => {
    const fault = new TypeError("fetch failed");
    await expect(fakeFetch(fault).fetch(URL_A)).rejects.toBe(fault);
    await expect(fakeFetch([() => fault]).fetch(URL_A)).rejects.toBe(fault);
  });

  it.each([
    ["no body", undefined, undefined],
    ["an empty text", "", ""],
    ["a text", '{"a":1}', '{"a":1}'],
    ["a form", new URLSearchParams({ q: "a b" }), "q=a+b"],
    ["bytes", new TextEncoder().encode("bytes"), "bytes"],
  ])("records %s", async (_name, body, text) => {
    const { fetch, calls } = fakeFetch({});
    await fetch(URL_A, { method: "post", headers: [["X-Name", "v"]], ...(body === undefined ? {} : { body }) });
    expect(calls[0]).toMatchObject({ url: URL_A, method: "POST", headers: { "x-name": "v" } });
    expect(calls[0]?.body).toBe(text);
  });

  it("records a Request, and leaves its body for the client", async () => {
    const { fetch, calls } = fakeFetch({});
    const request = new Request(URL_A, { method: "PUT", headers: { a: "1" }, body: "whole" });
    await fetch(request);
    expect(calls[0]).toMatchObject({ url: URL_A, method: "PUT", body: "whole", init: undefined });
    expect(calls[0]?.headers["a"]).toBe("1");
    expect(await request.text()).toBe("whole");
  });

  it("rejects at an abort while the answer is not ready, and before the call for an aborted signal", async () => {
    const { fetch, calls } = fakeFetch(() => new Promise(() => undefined));
    const stop = new AbortController();
    const waiting = fetch(URL_A, { signal: stop.signal });
    const reason = new Error("the caller stopped");
    stop.abort(reason);
    await expect(waiting).rejects.toBe(reason);
    await expect(fetch(URL_A, { signal: stop.signal })).rejects.toBe(reason);
    expect(calls).toHaveLength(1);
  });

  it("fits the type of the global fetch and a smaller type of a client", () => {
    expectTypeOf<FakeFetch["fetch"]>().toExtend<typeof fetch>();
    expectTypeOf<FakeFetch["fetch"]>().toExtend<(url: string, init: { headers: Record<string, string>; signal: AbortSignal }) => Promise<{ ok: boolean; json(): Promise<unknown> }>>();
  });
});

describe("the body of an answer", () => {
  it.each([
    ["a buffer", () => new TextEncoder().encode("text").buffer],
    ["a view", () => new DataView(new TextEncoder().encode("text").buffer)],
    ["a blob", () => new Blob(["text"])],
    ["a stream", () => new Blob(["text"]).stream()],
  ])("goes as it is for %s", async (_name, body) => {
    const response = await fakeFetch({ body: body() }).fetch("https://api.test/");
    expect(await response.text()).toBe("text");
    expect(response.headers.get("content-type")).not.toBe("application/json");
  });
});
