import { describe, expect, test } from "bun:test";
import { noopPropagator, createPropagator } from "./propagator.ts";
import { createRecordingSentry } from "./testing.ts";
import type { TelemetrySettings } from "./settings.ts";
import { createWebTelemetry, noopWebTelemetry } from "./web.ts";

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
    await web.traceRequest(req("/"), null, async (h) => ((head = h), 1), ok);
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
    expect(sentry.events.map((e) => (e.error as Error).message)).toEqual(["a", "b"]);
    expect(sentry.events[0]?.spanId).toBe(sentry.spans[0]?.spanId);
  });
});

describe("noop", () => {
  test("noopWebTelemetry passes an empty page head", async () => {
    let head = "x";
    await noopWebTelemetry.traceRequest(req("/"), null, async (h) => ((head = h), 1), ok);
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

type Call = { file: string; name: string } | undefined;
/** `nameRemoteCall` lands in task 3; until then the test reaches it through this view. */
type Naming = {
  nameRemoteCall<R>(call: Call, fn: () => Promise<R>, status: (r: R) => number): Promise<R>;
};

// TODO(task 3): unskip when `WebTelemetry.nameRemoteCall` exists (then drop `Naming`)
describe("nameRemoteCall", () => {
  const FILE = "src/routes/greeting.remote.ts";
  test.skip("creates remote:<file>/<name> in the request trace", async () => {
    const { sentry, web } = setup();
    await web.traceRequest(
      req("/_app/remote/1124t3j/getGreeting"),
      null,
      () =>
        (web as unknown as Naming).nameRemoteCall(
          { file: FILE, name: "getGreeting" },
          async () => 1,
          ok,
        ),
      ok,
    );
    const [request, call] = sentry.spans;
    expect(call).toMatchObject({
      name: `remote:${FILE}/getGreeting`,
      traceId: request?.traceId,
      parentId: request?.spanId,
    });
    expect(call?.attributes["http.response.status_code"]).toBe(200);
  });

  test.skip("creates no span when the call is unidentified", async () => {
    const { sentry, web } = setup();
    const value = await web.traceRequest(
      req("/_app/remote/zzz/x"),
      null,
      () => (web as unknown as Naming).nameRemoteCall(undefined, async () => 7, ok),
      ok,
    );
    expect(value).toBe(7);
    expect(sentry.spans.map((s) => s.name)).toEqual(["GET /_app/remote/zzz/x"]);
  });
});
