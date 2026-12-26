import { describe, expect, mock, test } from "bun:test";
import {
  browserHandleError,
  readPageConfig,
  startBrowserTelemetry,
  type PageDocument,
  type SentrySvelteKitModule,
} from "../src/client.ts";

type StubDoc = { json?: string | undefined; meta?: Record<string, string> };

/** Minimal page document: the config script element and `<meta>` lookups. */
function stubDoc({ json, meta = {} }: StubDoc): PageDocument {
  return {
    getElementById: (id: string) =>
      id === "livespec-telemetry" && json !== undefined ? { textContent: json } : null,
    querySelector: (selector: string) => {
      const name = /meta\[name="(.+)"\]/.exec(selector)?.[1] ?? "";
      const content = meta[name];
      return content === undefined ? null : { getAttribute: () => content };
    },
  };
}

const page = {
  dsn: "https://k@o.ingest.sentry.io/1",
  environment: "prod",
  release: "1.2.3",
  tracesSampleRate: 0.25,
  logs: true,
};
const TRACE = "0123456789abcdef0123456789abcdef-0123456789abcdef-1";
const BAGGAGE = "sentry-trace_id=0123456789abcdef0123456789abcdef";

function stubSentry() {
  const tracing = { name: "browserTracing" };
  const sentry = {
    init: mock((_options: unknown) => undefined),
    browserTracingIntegration: mock(() => tracing),
    captureException: mock((_e: unknown) => "id"),
  } satisfies SentrySvelteKitModule;
  return { sentry, tracing, module: sentry };
}

describe("readPageConfig", () => {
  test("reads settings and the trace meta tags", () => {
    const doc = stubDoc({
      json: JSON.stringify(page),
      meta: { "sentry-trace": TRACE, baggage: BAGGAGE },
    });
    expect(readPageConfig(doc)).toEqual({ ...page, sentryTrace: TRACE, baggage: BAGGAGE });
  });

  test("release and meta are optional", () => {
    const { release: _release, ...noRelease } = page;
    const config = readPageConfig(stubDoc({ json: JSON.stringify(noRelease) }));
    expect(config?.release).toBeUndefined();
    expect(config?.sentryTrace).toBeUndefined();
  });

  test.each([
    ["absent", undefined],
    ["malformed", "{nope"],
    ["not an object", "[1]"],
    ["missing dsn", JSON.stringify({ ...page, dsn: undefined })],
    ["empty dsn", JSON.stringify({ ...page, dsn: "" })],
    ["wrong sample rate type", JSON.stringify({ ...page, tracesSampleRate: "1" })],
    ["wrong logs type", JSON.stringify({ ...page, logs: "yes" })],
    ["wrong release type", JSON.stringify({ ...page, release: 3 })],
  ])("%s → undefined", (_name, json) => {
    expect(readPageConfig(stubDoc({ json }))).toBeUndefined();
  });
});

describe("startBrowserTelemetry", () => {
  test("Page without a DSN: starts nothing", async () => {
    const load = mock(async () => stubSentry().module);
    expect(await startBrowserTelemetry(stubDoc({}), { load })).toBe(false);
    expect(load).not.toHaveBeenCalled();
  });

  test("Browser starts from the page settings", async () => {
    const { sentry, tracing, module } = stubSentry();
    const doc = stubDoc({
      json: JSON.stringify(page),
      meta: { "sentry-trace": TRACE, baggage: BAGGAGE },
    });
    expect(await startBrowserTelemetry(doc, { load: async () => module })).toBe(true);
    expect(sentry.init).toHaveBeenCalledTimes(1);
    const options = sentry.init.mock.calls[0]?.[0];
    expect(options).toMatchObject({
      dsn: page.dsn,
      environment: "prod",
      release: "1.2.3",
      tracesSampleRate: 0.25,
      sendDefaultPii: false,
      initialScope: { tags: { service: "browser" } },
    });
    expect(options).toMatchObject({ integrations: [tracing] });
    // Trace meta never goes into init options: the SDK's pageload span reads the tags itself.
    expect(JSON.stringify(options)).not.toContain(TRACE);
  });

  test("SDK load failure resolves false without throwing", async () => {
    const doc = stubDoc({ json: JSON.stringify(page) });
    const load = async (): Promise<never> => {
      throw new Error("chunk failed");
    };
    expect(await startBrowserTelemetry(doc, { load })).toBe(false);
  });

  test("errors are forwarded once started", async () => {
    const { sentry, module } = stubSentry();
    await startBrowserTelemetry(stubDoc({ json: JSON.stringify(page) }), {
      load: async () => module,
    });
    const error = new Error("boom");
    browserHandleError(error);
    expect(sentry.captureException).toHaveBeenCalledWith(error);
  });

  test("a failing SDK does not throw to the page", async () => {
    const { sentry, module } = stubSentry();
    sentry.captureException.mockImplementation(() => {
      throw new Error("sdk");
    });
    await startBrowserTelemetry(stubDoc({ json: JSON.stringify(page) }), {
      load: async () => module,
    });
    expect(() => browserHandleError(new Error("boom"))).not.toThrow();
    expect(sentry.captureException).toHaveBeenCalledTimes(1);
  });
});
