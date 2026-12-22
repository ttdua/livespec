import { isRecord } from "@livespec/contracts";
import { describe, expect, test } from "bun:test";
import { startDaemonTelemetry } from "../src/daemon.ts";
import type { TelemetrySettings } from "../src/settings.ts";
import { fakeSentryBunModule } from "./testing.ts";

const settings: TelemetrySettings = {
  dsn: "https://k@o.ingest.sentry.io/1",
  environment: "dev",
  release: undefined,
  tracesSampleRate: 1,
  logs: true,
};

/** A complete fake SDK module that records `init` options and `close` timeouts. */
function stubModule(flush: boolean) {
  const calls: { init: unknown[]; close: number[] } = { init: [], close: [] };
  const behaviour = {
    close: (timeoutMs?: number): Promise<boolean> => {
      calls.close.push(timeoutMs ?? -1);
      return Promise.resolve(flush);
    },
  };
  const mod = fakeSentryBunModule({
    init: (options) => {
      calls.init.push(options);
      return undefined;
    },
    getTraceData: () => ({ "sentry-trace": "t" }),
    close: (timeoutMs) => behaviour.close(timeoutMs),
  });
  return { mod, behaviour, calls };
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
    const kept: unknown = Reflect.apply(integrations, undefined, [
      [{ name: "BunServer" }, { name: "Http" }],
    ]);
    expect(kept).toEqual([{ name: "Http" }]);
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
    const { mod, behaviour } = stubModule(true);
    behaviour.close = () => Promise.reject(new Error("flush failed"));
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
