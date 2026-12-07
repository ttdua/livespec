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
  const calls = { init: [] as Record<string, unknown>[], close: [] as number[] };
  const mod = {
    init: (o: Record<string, unknown>) => void calls.init.push(o),
    startSpan: (_o: unknown, fn: (s: unknown) => unknown) =>
      fn({ setAttribute() {}, setStatus() {} }),
    captureException: () => "id",
    continueTrace: (_o: unknown, fn: () => unknown) => fn(),
    getTraceData: () => ({ "sentry-trace": "t" }),
    logger: { debug() {}, info() {}, warn() {}, error() {} },
    close: (t: number) => (calls.close.push(t), Promise.resolve(flush)),
  } as unknown as SentryBunModule;
  return { mod, calls };
}

describe("startDaemonTelemetry", () => {
  test("inits once with daemon options and drops BunServer", async () => {
    const { mod, calls } = stubModule(true);
    await startDaemonTelemetry(settings, { load: async () => mod });
    expect(calls.init).toHaveLength(1);
    const o = calls.init[0] as {
      dsn: string;
      initialScope: { tags: { service: string } };
      integrations: (d: { name: string }[]) => { name: string }[];
    };
    expect(o.dsn).toBe(settings.dsn);
    expect(o.initialScope.tags.service).toBe("daemon");
    expect(o.integrations([{ name: "BunServer" }, { name: "Http" }])).toEqual([{ name: "Http" }]);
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
    const { mod } = stubModule(true);
    (mod as unknown as { close: () => Promise<boolean> }).close = () =>
      Promise.reject(new Error("flush failed"));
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
