import { isRecord } from "@livespec/contracts";
import { describe, expect, test } from "bun:test";
import { startDaemonTelemetry, type SentryBunModule } from "./daemon.ts";
import type { TelemetrySettings } from "./settings.ts";

const settings: TelemetrySettings = {
  dsn: "https://k@o.ingest.sentry.io/1",
  environment: "dev",
  release: undefined,
  tracesSampleRate: 1,
  logs: true,
};

function stubModule(flush: boolean) {
  const calls = { init: [] as unknown[], close: [] as number[] };
  const stub = {
    init: (o: Record<string, unknown>) => void calls.init.push(o),
    startSpan: (_o: unknown, fn: (s: unknown) => unknown) =>
      fn({ setAttribute() {}, setStatus() {} }),
    captureException: () => "id",
    continueTrace: (_o: unknown, fn: () => unknown) => fn(),
    getTraceData: () => ({ "sentry-trace": "t" }),
    logger: { debug() {}, info() {}, warn() {}, error() {} },
    close: (t: number) => (calls.close.push(t), Promise.resolve(flush)),
  };
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- partial stub of the SDK module (startSpanManual, getActiveSpan, withActiveSpan are unused here)
  const mod = stub as unknown as SentryBunModule;
  return { mod, stub, calls };
}

describe("startDaemonTelemetry", () => {
  test("inits once with daemon options and drops BunServer", async () => {
    const { mod, calls } = stubModule(true);
    await startDaemonTelemetry(settings, { load: async () => mod });
    expect(calls.init).toHaveLength(1);
    const o = calls.init[0];
    expect(o).toMatchObject({
      dsn: settings.dsn,
      initialScope: { tags: { service: "daemon" } },
    });
    const integrations = isRecord(o) ? o.integrations : undefined;
    if (typeof integrations !== "function") throw new Error("integrations is not a function");
    expect(integrations([{ name: "BunServer" }, { name: "Http" }])).toEqual([{ name: "Http" }]);
  });

  test("close() flushes with 2000ms", async () => {
    const { mod, calls } = stubModule(true);
    const t = await startDaemonTelemetry(settings, { load: async () => mod });
    await t.close();
    expect(calls.close).toEqual([2000]);
  });

  test("close() resolves when flush times out", async () => {
    const { mod } = stubModule(false);
    const t = await startDaemonTelemetry(settings, { load: async () => mod });
    await expect(t.close()).resolves.toBeUndefined();
  });

  test("close() resolves when the SDK close rejects", async () => {
    const { mod, stub } = stubModule(true);
    stub.close = () => Promise.reject(new Error("flush failed"));
    const t = await startDaemonTelemetry(settings, { load: async () => mod });
    await expect(t.close()).resolves.toBeUndefined();
  });

  test("exposes tracer, web and propagator over the module", async () => {
    const { mod } = stubModule(true);
    const t = await startDaemonTelemetry(settings, { load: async () => mod });
    expect(t.web.enabled).toBe(true);
    expect(t.tracer.span("s", () => 3)).toBe(3);
    expect(t.propagator.inject()).toEqual({ "sentry-trace": "t" });
  });
});
