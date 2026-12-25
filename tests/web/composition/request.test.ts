import { describe, expect, test } from "bun:test";
import { createRegistry, scoped, token, value, type Scope } from "@livespec/di";
import { createRecordingSentry } from "@livespec/telemetry/testing";
import { createWebTelemetry, noopWebTelemetry, type WebTelemetry } from "@livespec/telemetry";
import {
  createHandle,
  reportServerError,
  type RequestEventLike,
  type ResolveOptions,
} from "../../../apps/web/src/lib/server/composition/request.ts";
import { isRecord, type Logger } from "@livespec/contracts";
import { noopLogger } from "@livespec/contracts/fakes";
import { defined, requestScope } from "../support/helpers.ts";
import {
  LoggerToken,
  WebTelemetryToken,
} from "../../../apps/web/src/lib/server/composition/tokens.ts";

type Svc = { id: number };
const SvcToken = token<Svc>("svc");

/** A registry with the request-time app bindings the handle needs. */
const appRegistry = (web: WebTelemetry = noopWebTelemetry, logger: Logger = noopLogger) =>
  createRegistry().bind(WebTelemetryToken, value(web)).bind(LoggerToken, value(logger));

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
    ...noopWebTelemetry,
    enabled: true,
    async traceRequest(_req, routeId, fn, status) {
      const result = await fn(pageHead);
      calls.push({ routeId, status: status(result) });
      return result;
    },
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
      resolve: (e) => new Response(String(requestScope(e).resolve(SvcToken).id)),
    });
    expect(await got.text()).toBe("1");
  });

  test("request scope disposed after the response", async () => {
    const { handle, disposed } = setup();
    const event = newEvent();
    let svc: Svc | undefined;
    await handle({
      event,
      resolve: (e) => {
        svc = requestScope(e).resolve(SvcToken);
        return new Response("ok");
      },
    });
    expect(disposed).toEqual([defined(svc)]);
  });

  test("disposes the scope when resolve throws", async () => {
    const { handle, disposed } = setup();
    const boom = new Error("boom");
    const promise = handle({
      event: newEvent(),
      resolve: (e) => {
        requestScope(e).resolve(SvcToken);
        throw boom;
      },
    });
    await expect(promise).rejects.toBe(boom);
    expect(disposed.length).toBe(1);
  });

  test("Failed disposal after a handler error", async () => {
    const boom = new Error("boom");
    const warned: { msg: string; fields: unknown }[] = [];
    const app = appRegistry(noopWebTelemetry, {
      ...noopLogger,
      warn: (msg, fields) => void warned.push({ msg, fields }),
    })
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
        requestScope(e).resolve(SvcToken);
        throw boom;
      },
    });
    await expect(promise).rejects.toBe(boom);
    expect(warned).toEqual([
      { msg: "request scope not disposed", fields: { route: "/", error: "AggregateError" } },
    ]);
    expect(JSON.stringify(warned)).not.toContain("dispose failed");
  });

  test("a throwing logger does not replace the handler error", async () => {
    const boom = new Error("boom");
    const app = appRegistry(noopWebTelemetry, {
      ...noopLogger,
      warn: () => {
        throw new Error("log down");
      },
    })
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
        requestScope(e).resolve(SvcToken);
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
      resolve: (e) => new Response(String(requestScope(e).resolve(SvcToken).id)),
    });
    await expect(promise).rejects.toBeInstanceOf(AggregateError);
  });

  test("scopes are not shared between requests", async () => {
    const { handle } = setup();
    const resolveSvc = (e: RequestEventLike) =>
      new Response(String(requestScope(e).resolve(SvcToken).id));
    const a = await handle({ event: newEvent(), resolve: resolveSvc });
    const b = await handle({ event: newEvent(), resolve: resolveSvc });
    expect(await a.text()).not.toBe(await b.text());
  });
});

const FILES = { "1124t3j": "src/routes/greeting.remote.ts" };
const settings = {
  dsn: "https://k@o.ingest.sentry.io/1",
  environment: "dev",
  release: undefined,
  tracesSampleRate: 1,
  logs: false,
};

function remoteEvent(path: string): RequestEventLike {
  return {
    locals: {},
    request: new Request(`http://127.0.0.1${path}`, { method: "POST" }),
    route: { id: null },
  };
}

describe("createHandle remote calls", () => {
  function traced() {
    const sentry = createRecordingSentry();
    const web = createWebTelemetry(sentry, settings);
    return { sentry, handle: createHandle(() => appRegistry(web).build(), FILES) };
  }

  test("a remote call runs in a span named by file and function, without argument or query", async () => {
    const { sentry, handle } = traced();
    await handle({
      event: remoteEvent("/_app/remote/1124t3j/getGreeting?payload=SECRET"),
      resolve: () => new Response("ok"),
    });
    expect(sentry.spans.map((s) => s.name)).toEqual([
      "POST /_app/remote/1124t3j/getGreeting",
      "remote:src/routes/greeting.remote.ts/getGreeting",
    ]);
    expect(JSON.stringify(sentry.spans)).not.toContain("SECRET");
  });

  test("an unknown hash keeps only the request span", async () => {
    const { sentry, handle } = traced();
    await handle({ event: remoteEvent("/_app/remote/zzz/x"), resolve: () => new Response("ok") });
    expect(sentry.spans).toHaveLength(1);
  });

  test("an event stream gets a stream span that outlives the request span and the scope", async () => {
    const { sentry, handle } = traced();
    let controller!: ReadableStreamDefaultController<Uint8Array>;
    const source = new ReadableStream<Uint8Array>({ start: (c) => void (controller = c) });
    const response = await handle({
      event: remoteEvent("/_app/remote/1124t3j/watch"),
      resolve: () =>
        new Response(source, { status: 200, headers: { "content-type": "text/event-stream" } }),
    });
    const [request, call, stream] = sentry.spans;
    expect(response.headers.get("content-type")).toBe("text/event-stream");
    expect(stream).toMatchObject({
      name: "remote:src/routes/greeting.remote.ts/watch",
      traceId: request?.traceId,
      parentId: request?.spanId,
    });
    expect(call?.endedAt).toBeDefined();
    expect(request?.endedAt).toBeDefined();
    expect(stream?.endedAt).toBeUndefined();
    const reader = defined(response.body).getReader();
    controller.enqueue(new TextEncoder().encode("data: 1\n\n"));
    expect(new TextDecoder().decode((await reader.read()).value)).toBe("data: 1\n\n");
    controller.close();
    expect((await reader.read()).done).toBe(true);
    expect(stream?.endedAt).toBeGreaterThan(defined(request?.endedAt));
  });

  test("a failing call records the status reportServerError left, not the 200 kit answers", async () => {
    const { sentry, handle } = traced();
    await handle({
      event: remoteEvent("/_app/remote/1124t3j/getGreeting"),
      resolve: (event) => {
        reportServerError({
          kind: "unknown",
          error: new Error("boom"),
          event: { locals: event.locals, route: event.route },
        });
        return new Response('{"type":"error"}', { status: 200 });
      },
    });
    const call = sentry.spans[1];
    expect(call?.attributes["http.response.status_code"]).toBe(500);
    expect(call?.status?.code).toBe(2);
  });

  test("a validation failure records 400 without an error status", async () => {
    const { sentry, handle } = traced();
    await handle({
      event: remoteEvent("/_app/remote/1124t3j/getGreeting"),
      resolve: (event) => {
        reportServerError({
          kind: "validation",
          error: { status: 400, message: "Bad Request" },
          event: { locals: event.locals, route: event.route },
        });
        return new Response('{"type":"error"}', { status: 200 });
      },
    });
    expect(sentry.spans[1]?.attributes["http.response.status_code"]).toBe(400);
    expect(sentry.spans[1]?.status).toBeUndefined();
  });

  test("without telemetry the event stream response is returned untouched", async () => {
    const handle = createHandle(() => appRegistry().build(), FILES);
    const response = new Response(new ReadableStream(), {
      headers: { "content-type": "text/event-stream" },
    });
    const got = await handle({
      event: remoteEvent("/_app/remote/1124t3j/watch"),
      resolve: () => response,
    });
    expect(got).toBe(response);
  });

  test("a non-remote event stream is left alone", async () => {
    const { sentry, handle } = traced();
    const response = await handle({
      event: remoteEvent("/events"),
      resolve: () => new Response("x", { headers: { "content-type": "text/event-stream" } }),
    });
    expect(await response.text()).toBe("x");
    expect(sentry.spans).toHaveLength(1);
  });
});

describe("reportServerError", () => {
  function reporter() {
    const captured: { error: unknown; status: number | undefined }[] = [];
    const logged: { msg: string; fields: unknown }[] = [];
    const debugged: { msg: string; fields: unknown }[] = [];
    const web: WebTelemetry = {
      ...noopWebTelemetry,
      captureError: (error, status) => void captured.push({ error, status }),
    };
    const logger: Logger = {
      ...noopLogger,
      error: (msg, fields) => void logged.push({ msg, fields }),
      debug: (msg, fields) => void debugged.push({ msg, fields }),
    };
    const app = createRegistry()
      .bind(WebTelemetryToken, value(web))
      .bind(LoggerToken, value(logger))
      .build();
    const event = (scope?: Scope) => ({
      locals: scope === undefined ? {} : { scope },
      route: { id: "/x" },
    });
    return { app, captured, logged, debugged, event };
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

  test("Capture fails", () => {
    const entries: { level: string; msg: string; fields: unknown }[] = [];
    const logger: Logger = {
      ...noopLogger,
      warn: (msg, fields) => void entries.push({ level: "warn", msg, fields }),
      error: (msg, fields) => void entries.push({ level: "error", msg, fields }),
    };
    const app = appRegistry(
      {
        ...noopWebTelemetry,
        captureError: () => {
          throw new TypeError("capture down");
        },
      },
      logger,
    ).build();
    reportServerError({
      kind: "unknown",
      error: new Error("boom"),
      event: { locals: { scope: app.createScope("request") }, route: { id: "/x" } },
    });
    expect(entries).toEqual([
      {
        level: "warn",
        msg: "server error not captured",
        fields: { route: "/x", error: "TypeError" },
      },
      {
        level: "error",
        msg: "unexpected server error",
        fields: { status: undefined, route: "/x", message: "boom" },
      },
    ]);
  });

  test("Logger fails while an error is reported", () => {
    const fail = () => {
      throw new Error("log down");
    };
    const logger: Logger = {
      debug: fail,
      info: fail,
      warn: fail,
      error: fail,
      child: () => logger,
    };
    const app = appRegistry(
      {
        ...noopWebTelemetry,
        captureError: () => {
          throw new Error("capture down");
        },
      },
      logger,
    ).build();
    const event = {
      locals: { scope: app.createScope("request") },
      route: { id: "/x" },
    };
    for (const error of [new Error("boom"), Object.create(null)]) {
      expect(() => reportServerError({ kind: "unknown", error, event })).not.toThrow();
    }
    expect(() =>
      reportServerError({ kind: "validation", error: { status: 400 }, event }),
    ).not.toThrow();
  });

  const rejected = {
    kind: "validation" as const,
    error: { status: 400, message: "Bad Request" },
    issues: [{ message: "SECRET is wrong", path: ["name", { key: 0 }, { key: "city" }] }],
    remote: { file: "src/routes/greeting.remote.ts", name: "getGreeting" },
  };

  test("a validation failure logs one debug line with the call and field paths only", () => {
    const { app, captured, logged, debugged, event } = reporter();
    reportServerError({ ...rejected, event: event(app.createScope("request")) });
    expect(debugged).toEqual([
      {
        msg: "remote validation failed",
        fields: { call: "src/routes/greeting.remote.ts/getGreeting", issues: ["name.0.city"] },
      },
    ]);
    expect(JSON.stringify(debugged)).not.toContain("is wrong");
    expect(captured).toEqual([]);
    expect(logged).toEqual([]);
  });

  test("a validation failure never logs the rejected value", () => {
    const { app, debugged, event } = reporter();
    reportServerError({
      ...rejected,
      error: { status: 400, message: "SECRET" },
      issues: [{ message: "SECRET", path: ["name"] }],
      event: event(app.createScope("request")),
    });
    expect(JSON.stringify(debugged)).not.toContain("SECRET");
  });

  test("issues are capped and a path item without key never renders as [object Object]", () => {
    const { app, debugged, event } = reporter();
    const issues = Array.from({ length: 30 }, () => ({ path: [{ nokey: 1 }, "x".repeat(100)] }));
    reportServerError({ ...rejected, issues, event: event(app.createScope("request")) });
    const fields = debugged[0]?.fields;
    const logged = isRecord(fields) && Array.isArray(fields.issues) ? fields.issues : [];
    expect(logged).toHaveLength(20);
    expect(logged[0]).toBe("x".repeat(64));
    expect(JSON.stringify(debugged)).not.toContain("[object Object]");
  });

  test("an unidentified validation failure uses the route id", () => {
    const { app, debugged, event } = reporter();
    reportServerError({ ...rejected, remote: undefined, event: event(app.createScope("request")) });
    expect(debugged[0]?.fields).toMatchObject({ call: "/x" });
  });

  test("a throwing logger does not make reporting throw", () => {
    const app = createRegistry()
      .bind(WebTelemetryToken, value(noopWebTelemetry))
      .bind(
        LoggerToken,
        value<Logger>({
          ...noopLogger,
          debug: () => {
            throw new Error("log down");
          },
        }),
      )
      .build();
    expect(() =>
      reportServerError({
        ...rejected,
        event: { locals: { scope: app.createScope("request") }, route: { id: "/x" } },
      }),
    ).not.toThrow();
  });
});
