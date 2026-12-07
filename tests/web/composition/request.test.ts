import { describe, expect, test } from "bun:test";
import { createRegistry, scoped, token, value, type Scope } from "@livespec/di";
import { noopWebTelemetry, type WebTelemetry } from "@livespec/telemetry";
import {
  createHandle,
  reportServerError,
  type RequestEventLike,
  type ResolveOptions,
} from "../../../apps/web/src/lib/server/composition/request.ts";
import type { Logger } from "@livespec/contracts";
import {
  LoggerToken,
  WebTelemetryToken,
} from "../../../apps/web/src/lib/server/composition/tokens.ts";

type Svc = { id: number };
const SvcToken = token<Svc>("svc");

/** A registry with the request-time app bindings the handle needs. */
const appRegistry = (web: WebTelemetry = noopWebTelemetry) =>
  createRegistry().bind(WebTelemetryToken, value(web));

function setup() {
  const disposed: Svc[] = [];
  let n = 0;
  const app = appRegistry()
    .bind(
      SvcToken,
      scoped("request", () => ({ id: ++n }), {
        dispose: (s) => {
          disposed.push(s);
        },
      }),
    )
    .build();
  return { app, disposed, handle: createHandle(() => app) };
}

const newEvent = (routeId: string | null = "/"): RequestEventLike => ({
  locals: {},
  request: new Request("http://127.0.0.1/"),
  route: { id: routeId },
});

const PAGE = "<head>%livespec.telemetry%</head><body></body>";

/** A web telemetry that records `traceRequest` calls and hands out `pageHead`. */
function recordingWeb(pageHead: string) {
  const calls: { routeId: string | null; status: number }[] = [];
  const web: WebTelemetry = {
    enabled: true,
    async traceRequest(_req, routeId, fn, status) {
      const result = await fn(pageHead);
      calls.push({ routeId, status: status(result) });
      return result;
    },
    captureError: () => {},
  };
  return { web, calls };
}

/** A `resolve` that renders `PAGE` through the given `transformPageChunk`, like kit does. */
const renderPage = (_e: RequestEventLike, opts?: ResolveOptions) =>
  new Response(opts?.transformPageChunk?.({ html: PAGE, done: true }) ?? PAGE, { status: 201 });

describe("createHandle telemetry", () => {
  test("traces the request with the route id and the response status", async () => {
    const { web, calls } = recordingWeb("");
    const handle = createHandle(() => appRegistry(web).build());
    await handle({ event: newEvent("/changes/[id]"), resolve: renderPage });
    expect(calls).toEqual([{ routeId: "/changes/[id]", status: 201 }]);
  });

  test("the placeholder becomes the page head, inserted literally", async () => {
    const head = '<meta name="sentry-trace" content="$&$1">';
    const { web } = recordingWeb(head);
    const handle = createHandle(() => appRegistry(web).build());
    const response = await handle({ event: newEvent(), resolve: renderPage });
    expect(await response.text()).toBe(`<head>${head}</head><body></body>`);
  });

  test("Page without a DSN", async () => {
    const handle = createHandle(() => appRegistry().build());
    const html = await (await handle({ event: newEvent(), resolve: renderPage })).text();
    expect(html).toBe("<head></head><body></body>");
    expect(html).not.toContain("sentry-trace");
    expect(html).not.toContain("livespec-telemetry");
  });
});

describe("createHandle", () => {
  test("request service resolves through locals", async () => {
    const { handle } = setup();
    const event = newEvent();
    const got = await handle({
      event,
      resolve: (e) => (e.locals.scope as Scope).resolve(SvcToken),
    });
    expect(got.id).toBe(1);
  });

  test("request scope disposed after the response", async () => {
    const { handle, disposed } = setup();
    const event = newEvent();
    let svc: Svc | undefined;
    await handle({
      event,
      resolve: (e) => {
        svc = (e.locals.scope as Scope).resolve(SvcToken);
        return "ok";
      },
    });
    expect(disposed).toEqual([svc as Svc]);
  });

  test("disposes the scope when resolve throws", async () => {
    const { handle, disposed } = setup();
    const boom = new Error("boom");
    const promise = handle({
      event: newEvent(),
      resolve: (e) => {
        (e.locals.scope as Scope).resolve(SvcToken);
        throw boom;
      },
    });
    await expect(promise).rejects.toBe(boom);
    expect(disposed.length).toBe(1);
  });

  test("keeps the handler error when disposal also fails", async () => {
    const boom = new Error("boom");
    const app = appRegistry()
      .bind(
        SvcToken,
        scoped("request", () => ({ id: 1 }), {
          dispose: () => {
            throw new Error("dispose failed");
          },
        }),
      )
      .build();
    const promise = createHandle(() => app)({
      event: newEvent(),
      resolve: (e) => {
        (e.locals.scope as Scope).resolve(SvcToken);
        throw boom;
      },
    });
    await expect(promise).rejects.toBe(boom);
  });

  test("rejects with the disposal error when the handler succeeded", async () => {
    const app = appRegistry()
      .bind(
        SvcToken,
        scoped("request", () => ({ id: 1 }), {
          dispose: () => {
            throw new Error("dispose failed");
          },
        }),
      )
      .build();
    const promise = createHandle(() => app)({
      event: newEvent(),
      resolve: (e) => (e.locals.scope as Scope).resolve(SvcToken),
    });
    await expect(promise).rejects.toBeInstanceOf(AggregateError);
  });

  test("scopes are not shared between requests", async () => {
    const { handle } = setup();
    const resolveSvc = (e: RequestEventLike) => (e.locals.scope as Scope).resolve(SvcToken);
    const a = await handle({ event: newEvent(), resolve: resolveSvc });
    const b = await handle({ event: newEvent(), resolve: resolveSvc });
    expect(a).not.toBe(b);
  });
});

describe("reportServerError", () => {
  function reporter() {
    const captured: { error: unknown; status: number | undefined }[] = [];
    const logged: { msg: string; fields: unknown }[] = [];
    const web: WebTelemetry = {
      ...noopWebTelemetry,
      captureError: (error, status) => void captured.push({ error, status }),
    };
    const logger = { error: (msg: string, fields: unknown) => void logged.push({ msg, fields }) };
    const app = createRegistry()
      .bind(WebTelemetryToken, value(web))
      .bind(LoggerToken, value(logger as unknown as Logger))
      .build();
    const event = (scope?: Scope) => ({ locals: { scope }, route: { id: "/x" } });
    return { app, captured, logged, event };
  }

  test("unknown errors are captured and logged without stack or query", () => {
    const { app, captured, logged, event } = reporter();
    const boom = new Error("boom");
    reportServerError({ kind: "unknown", error: boom, event: event(app.createScope("request")) });
    expect(captured).toEqual([{ error: boom, status: undefined }]);
    expect(logged).toEqual([
      {
        msg: "unexpected server error",
        fields: { status: undefined, route: "/x", message: "boom" },
      },
    ]);
  });

  test("framework errors below 500 and app errors are neither captured nor logged", () => {
    const { app, captured, logged, event } = reporter();
    const scope = app.createScope("request");
    reportServerError({
      kind: "framework",
      error: { status: 404, message: "nf" },
      event: event(scope),
    });
    reportServerError({ kind: "app", error: { status: 500, message: "x" }, event: event(scope) });
    expect(captured).toEqual([]);
    expect(logged).toEqual([]);
  });

  test("framework errors at 500 or above are captured and logged", () => {
    const { app, captured, logged, event } = reporter();
    reportServerError({
      kind: "framework",
      error: { status: 502, message: "bad" },
      event: event(app.createScope("request")),
    });
    expect(captured).toHaveLength(1);
    expect(logged[0]?.fields).toEqual({ status: 502, route: "/x", message: "bad" });
  });

  test("never throws, also without a request scope", () => {
    const { event } = reporter();
    expect(() => reportServerError({ kind: "unknown", error: 1, event: event() })).not.toThrow();
  });
});
