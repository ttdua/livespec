import { describe, expect, test } from "bun:test";
import { noopPropagator, createPropagator } from "../src/propagator.ts";
import { createRecordingSentry } from "./testing.ts";
import type { TelemetrySettings } from "../src/settings.ts";
import { createWebTelemetry, noopWebTelemetry } from "../src/web.ts";

const settings: TelemetrySettings = {
  dsn: "https://k@o.ingest.sentry.io/1",
  environment: "dev",
  release: undefined,
  tracesSampleRate: 1,
  logs: false,
};
const T = "c".repeat(32);
const ok = () => 200;

function setup() {
  const sentry = createRecordingSentry();
  return { sentry, web: createWebTelemetry(sentry, settings) };
}
const req = (path: string, headers: Record<string, string> = {}) => ({
  method: "GET",
  url: `http://localhost:3000${path}`,
  headers: new Headers(headers),
});

describe("traceRequest", () => {
  test("continues sentry-trace and names the span by route id", async () => {
    const { sentry, web } = setup();
    await web.traceRequest(
      req("/x", { "sentry-trace": `${T}-${"d".repeat(16)}-1` }),
      "/x",
      async () => 1,
      ok,
    );
    expect(sentry.spans[0]).toMatchObject({ name: "GET /x", op: "http.server", traceId: T });
  });

  test("falls back to the path and records the status on a new trace", async () => {
    const { sentry, web } = setup();
    await web.traceRequest(
      req("/y"),
      null,
      async () => 1,
      () => 201,
    );
    expect(sentry.spans[0]?.name).toBe("GET /y");
    expect(sentry.spans[0]?.traceId).not.toBe(T);
    expect(sentry.spans[0]?.attributes["http.response.status_code"]).toBe(201);
  });

  test("query string never reaches recorded data", async () => {
    const { sentry, web } = setup();
    await web.traceRequest(req("/?q=SECRET"), null, async () => 1, ok);
    expect(JSON.stringify(sentry.spans)).not.toContain("SECRET");
  });

  test("pageHead carries the request span's trace id", async () => {
    const { sentry, web } = setup();
    let head = "";
    await web.traceRequest(
      req("/"),
      null,
      async (h) => {
        head = h;
        return 1;
      },
      ok,
    );
    expect(head).toContain(`<meta name="sentry-trace" content="${sentry.spans[0]?.traceId}-`);
  });

  test("a rejected fn marks the span as an error and rethrows", async () => {
    const { sentry, web } = setup();
    await expect(
      web.traceRequest(req("/"), null, () => Promise.reject(new Error("x")), ok),
    ).rejects.toThrow("x");
    expect(sentry.spans[0]?.status?.code).toBe(2);
  });
});

describe("captureError", () => {
  test("captures on the active span for 500 and unknown, not for 404", async () => {
    const { sentry, web } = setup();
    await web.traceRequest(
      req("/"),
      null,
      async () => {
        web.captureError(new Error("a"), 500);
        web.captureError(new Error("b"), undefined);
        web.captureError(new Error("c"), 404);
      },
      ok,
    );
    expect(sentry.events.map((e) => (e.error instanceof Error ? e.error.message : ""))).toEqual([
      "a",
      "b",
    ]);
    expect(sentry.events[0]?.spanId).toBe(sentry.spans[0]?.spanId);
  });
});

describe("noop", () => {
  test("noopWebTelemetry passes an empty page head", async () => {
    let head = "x";
    await noopWebTelemetry.traceRequest(
      req("/"),
      null,
      async (h) => {
        head = h;
        return 1;
      },
      ok,
    );
    expect(head).toBe("");
    expect(noopWebTelemetry.enabled).toBe(false);
  });
});

describe("propagator", () => {
  test("inject returns trace data of the active span", () => {
    const sentry = createRecordingSentry();
    const data = sentry.startSpan({ name: "s" }, () => createPropagator(sentry).inject());
    expect(data["sentry-trace"]).toContain("-");
  });
  test("Propagator without a DSN injects nothing", () => {
    expect(noopPropagator.inject()).toEqual({});
  });
});

describe("nameRemoteCall", () => {
  const FILE = "src/routes/greeting.remote.ts";
  const call = { file: FILE, name: "getGreeting" };
  const inRequest = <R>(web: ReturnType<typeof setup>["web"], fn: () => Promise<R>) =>
    web.traceRequest(req("/_app/remote/1124t3j/getGreeting?q=SECRET"), null, fn, ok);

  test("creates remote:<file>/<name> in the request trace", async () => {
    const { sentry, web } = setup();
    await inRequest(web, () => web.nameRemoteCall(call, async () => 1, ok));
    const [request, span] = sentry.spans;
    expect(span).toMatchObject({
      name: `remote:${FILE}/getGreeting`,
      traceId: request?.traceId,
      parentId: request?.spanId,
    });
    expect(span?.attributes["http.response.status_code"]).toBe(200);
    expect(span?.status).toBeUndefined();
  });

  test("a failing call records status 500 and an error status", async () => {
    const { sentry, web } = setup();
    await inRequest(web, () =>
      web.nameRemoteCall(
        call,
        async () => 1,
        () => 500,
      ),
    );
    expect(sentry.spans[1]?.attributes["http.response.status_code"]).toBe(500);
    expect(sentry.spans[1]?.status?.code).toBe(2);
  });

  test("a throwing call marks the span as an error and rethrows", async () => {
    const { sentry, web } = setup();
    await expect(
      inRequest(web, () => web.nameRemoteCall(call, () => Promise.reject(new Error("x")), ok)),
    ).rejects.toThrow("x");
    expect(sentry.spans[1]?.status?.code).toBe(2);
  });

  test("creates no span when the call is unidentified", async () => {
    const { sentry, web } = setup();
    const value = await web.traceRequest(
      req("/_app/remote/zzz/x"),
      null,
      () => web.nameRemoteCall(undefined, async () => 7, ok),
      ok,
    );
    expect(value).toBe(7);
    expect(sentry.spans.map((s) => s.name)).toEqual(["GET /_app/remote/zzz/x"]);
  });

  test("neither the argument nor the query reaches the recorded data", async () => {
    const { sentry, web } = setup();
    await web.traceRequest(
      req("/_app/remote/1124t3j/getGreeting?q=SECRET"),
      null,
      () => web.nameRemoteCall(call, async () => "SECRET".length, ok),
      ok,
    );
    expect(JSON.stringify(sentry.spans)).not.toContain("SECRET");
    expect(JSON.stringify(sentry.events)).not.toContain("SECRET");
  });

  test("telemetry off is a pass-through", async () => {
    expect(await noopWebTelemetry.nameRemoteCall(call, async () => 3, ok)).toBe(3);
    const body = new ReadableStream<Uint8Array>();
    expect(noopWebTelemetry.traceStream("n", body)).toBe(body);
  });
});

describe("traceStream", () => {
  const NAME = "remote:src/routes/live.remote.ts/watch";
  const bytes = (text: string) => new TextEncoder().encode(text);
  const sourceOf = (chunks: string[], fail?: Error) => {
    let i = 0;
    return new ReadableStream<Uint8Array>({
      pull(controller) {
        const chunk = chunks[i++];
        if (chunk !== undefined) controller.enqueue(bytes(chunk));
        else if (fail) controller.error(fail);
        else controller.close();
      },
    });
  };
  /** Opens the stream inside a request span, as `createHandle` does, and returns it with the request. */
  async function open(
    web: ReturnType<typeof setup>["web"],
    body: ReadableStream<Uint8Array>,
    isCancel?: (error: unknown) => boolean,
  ) {
    return web.traceRequest(
      req("/_app/remote/h/watch"),
      null,
      async () => web.traceStream(NAME, body, isCancel),
      ok,
    );
  }

  test("ends after the last value, after the request span ended", async () => {
    const { sentry, web } = setup();
    const stream = await open(web, sourceOf(["a", "b"]));
    const [request, span] = sentry.spans;
    expect(request?.endedAt).toBe(1);
    expect(span).toMatchObject({
      name: NAME,
      traceId: request?.traceId,
      parentId: request?.spanId,
    });
    expect(span?.endedAt).toBeUndefined();
    const reader = stream.getReader();
    expect((await reader.read()).value).toEqual(bytes("a"));
    expect((await reader.read()).value).toEqual(bytes("b"));
    expect(span?.endedAt).toBeUndefined();
    expect((await reader.read()).done).toBe(true);
    expect(span?.endedAt).toBe(2);
    expect(span?.status?.code).toBe(1);
    expect(sentry.events).toEqual([]);
  });

  test("a client cancel ends the span ok and is not an error", async () => {
    const { sentry, web } = setup();
    let cancelled = false;
    const source = new ReadableStream<Uint8Array>({
      pull: (c) => c.enqueue(bytes("x")),
      cancel: () => void (cancelled = true),
    });
    const stream = await open(web, source);
    const reader = stream.getReader();
    await reader.read();
    await reader.cancel();
    expect(cancelled).toBe(true);
    expect(sentry.spans[1]?.endedAt).toBeDefined();
    expect(sentry.spans[1]?.status?.code).toBe(1);
    expect(sentry.events).toEqual([]);
  });

  test("a cancel while a read is pending ends the span ok without a late close or error", async () => {
    const { sentry, web } = setup();
    const unhandled: unknown[] = [];
    const onUnhandled = (reason: unknown) => void unhandled.push(reason);
    process.on("unhandledRejection", onUnhandled);
    const source = new ReadableStream<Uint8Array>({ pull: () => new Promise(() => {}) });
    const stream = await open(web, source);
    const reader = stream.getReader();
    const pending = reader.read();
    await Bun.sleep(5);
    await reader.cancel();
    await pending;
    await Bun.sleep(10);
    process.off("unhandledRejection", onUnhandled);
    expect(unhandled).toEqual([]);
    expect(sentry.spans[1]?.status?.code).toBe(1);
    expect(sentry.events).toEqual([]);
  });

  test("a failure ends the span with an error and captures it once in its trace", async () => {
    const { sentry, web } = setup();
    const boom = new Error("boom");
    const stream = await open(web, sourceOf(["a"], boom));
    const reader = stream.getReader();
    await reader.read();
    await expect(reader.read()).rejects.toBe(boom);
    const span = sentry.spans[1];
    expect(span?.status?.code).toBe(2);
    expect(span?.endedAt).toBeDefined();
    expect(sentry.events).toHaveLength(1);
    expect(sentry.events[0]).toMatchObject({
      error: boom,
      traceId: span?.traceId,
      spanId: span?.spanId,
    });
  });

  test("an AbortError from the source is a cancel, not a failure", async () => {
    const { sentry, web } = setup();
    const abort = new DOMException("aborted", "AbortError");
    const reader = (await open(web, sourceOf([], abort))).getReader();
    await expect(reader.read()).rejects.toBe(abort);
    expect(sentry.spans[1]?.status?.code).toBe(1);
    expect(sentry.events).toEqual([]);
  });

  test("an error the isCancel predicate accepts is a cancel", async () => {
    const { sentry, web } = setup();
    const reader = (await open(web, sourceOf([], new Error("closed")), () => true)).getReader();
    await expect(reader.read()).rejects.toThrow("closed");
    expect(sentry.spans[1]?.status?.code).toBe(1);
    expect(sentry.events).toEqual([]);
  });
});
