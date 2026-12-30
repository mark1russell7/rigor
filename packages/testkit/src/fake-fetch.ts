/**
 * A fake of `fetch` for the test of a client that gets its fetch as a parameter. It gives scripted answers, and it keeps
 * a record of each call. No request goes to the network.
 *
 * - One answer serves each call. A list serves one call with each answer. A function gives the answer of each call.
 * - A call after the end of a list rejects, and `unanswered` keeps it. Thus a retry loop of the client does not hide it.
 * - A call rejects when its signal aborts, as a real fetch does, also while the answer is not ready.
 *
 * The scripted server of the entry `/http` tests the bytes on the wire. The entry has no import, so it also runs in a browser.
 */

/** One answer: the parts of a response, a complete `Response`, or an `Error` that rejects the call as a network fault does. */
export type FakeAnswer = FakeResponse | Response | Error;

/** The parts of a response. */
export interface FakeResponse {
  /** The status. The default is 200. */
  readonly status?: number;
  readonly headers?: Readonly<Record<string, string>>;
  /** The body. A body of `Response` (a string, bytes, a blob, a form or a stream) goes as it is. Each other value goes as JSON, with the content type `application/json`. */
  readonly body?: unknown;
}

/** This function gives the answer of a call. `index` counts the calls from 0. */
export type FakeAnswerer = (call: FakeFetchCall, index: number) => FakeAnswer | Promise<FakeAnswer>;

/** The script of a fake fetch. */
export type FakeFetchScript = FakeAnswer | FakeAnswerer | readonly (FakeAnswer | FakeAnswerer)[];

/** The options of `fakeFetch`. */
export interface FakeFetchOptions {
  /** With `true`, the last answer of a list serves each later call too. The default is false: a later call rejects. */
  readonly repeatLast?: boolean;
}

/** The record of one call. */
export interface FakeFetchCall {
  /** The URL as the client gave it. */
  readonly url: string;
  /** The method in upper case. */
  readonly method: string;
  /** The headers of the request, with names in lower case. */
  readonly headers: Readonly<Record<string, string>>;
  /** The text of the body, or `undefined` for a request with no body. */
  readonly body: string | undefined;
  /** The options that the client gave, or `undefined`. */
  readonly init: RequestInit | undefined;
}

/** A fake fetch and its records. */
export interface FakeFetch {
  /** The function for the client. */
  readonly fetch: (input: string | URL | Request, init?: RequestInit) => Promise<Response>;
  /** Each call, in the sequence of the calls. */
  readonly calls: readonly FakeFetchCall[];
  /** The calls after the end of the list. A test expects this list to be empty. */
  readonly unanswered: readonly FakeFetchCall[];
  /** This function gives the count of the answers of the list that no call got. It is 0 for a script that is not a list. */
  left(): number;
}

/** The statuses of a response with no body. The constructor of `Response` refuses a body with them. */
const NO_BODY: ReadonlySet<number> = new Set([204, 205, 304]);

/** This function makes a fake fetch from its script. */
export function fakeFetch(script: FakeFetchScript, options: FakeFetchOptions = {}): FakeFetch {
  const list = Array.isArray(script) ? (script as readonly (FakeAnswer | FakeAnswerer)[]) : undefined;
  if (list?.length === 0 && options.repeatLast === true) throw new RangeError("fakeFetch: an empty list has no last answer to repeat.");
  const calls: FakeFetchCall[] = [];
  const unanswered: FakeFetchCall[] = [];

  const fetch = async (input: string | URL | Request, init?: RequestInit): Promise<Response> => {
    const request = typeof input === "object" && "url" in input ? input : undefined;
    const signal = init?.signal ?? request?.signal;
    signal?.throwIfAborted();
    const call: { -readonly [K in keyof FakeFetchCall]: FakeFetchCall[K] } = {
      url: request?.url ?? String(input),
      method: (init?.method ?? request?.method ?? "GET").toUpperCase(),
      headers: Object.fromEntries(new Headers(init?.headers ?? request?.headers)),
      body: typeof init?.body === "string" ? init.body : undefined,
      init,
    };
    // The record and the place in the list come before each wait, so calls at the same time keep their sequence
    const index = calls.push(call) - 1;
    const step = list === undefined ? (script as FakeAnswer | FakeAnswerer) : (list[index] ?? (options.repeatLast === true ? list.at(-1) : undefined));
    if (step === undefined) {
      unanswered.push(call);
      throw new Error(`fakeFetch: the list has ${list?.length ?? 0} answers, and call ${index + 1} is ${call.method} ${call.url}.`);
    }

    const answered = (async (): Promise<Response> => {
      if (init?.body !== undefined && init.body !== null) call.body ??= await new Response(init.body).text();
      else if (request !== undefined && request.body !== null) call.body = await request.clone().text();
      return responseOf(typeof step === "function" ? await step(call, index) : step);
    })();
    return signal ? untilAbort(answered, signal) : answered;
  };

  return { fetch, calls, unanswered, left: () => Math.max((list?.length ?? 0) - calls.length, 0) };
}

/** This function gives the response of an answer, or throws the error of the answer. */
function responseOf(answer: FakeAnswer): Response {
  if (answer instanceof Error) throw answer;
  // One answer can serve many calls, and each call reads its own copy of the body
  if (answer instanceof Response) return answer.clone();
  const status = answer.status ?? 200;
  const headers = new Headers(answer.headers);
  const { body } = answer;
  if (body === undefined || NO_BODY.has(status)) return new Response(null, { status, headers });
  if (isBody(body)) return new Response(body, { status, headers });
  if (!headers.has("content-type")) headers.set("content-type", "application/json");
  return new Response(JSON.stringify(body), { status, headers });
}

/** This function tells if `Response` takes a value as its body with no change. */
function isBody(value: unknown): value is ConstructorParameters<typeof Response>[0] {
  if (typeof value === "string" || value instanceof ArrayBuffer || ArrayBuffer.isView(value)) return true;
  return value instanceof Blob || value instanceof FormData || value instanceof URLSearchParams || value instanceof ReadableStream;
}

/** This function gives the value of a promise, and rejects with the reason of the signal when it aborts first. */
function untilAbort<T>(promise: Promise<T>, signal: AbortSignal): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const abort = (): void => reject(signal.reason);
    signal.addEventListener("abort", abort, { once: true });
    void promise.then(resolve, reject).finally(() => signal.removeEventListener("abort", abort));
  });
}
