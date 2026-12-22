import { describe, expect, test } from "bun:test";
import { browserInitOptions, daemonInitOptions } from "../src/init-options.ts";
import { scrub, scrubLog } from "../src/scrub.ts";
import type { TelemetrySettings } from "../src/settings.ts";

const base: TelemetrySettings = {
  dsn: "https://k@o.ingest.sentry.io/1",
  environment: "dev",
  release: undefined,
  tracesSampleRate: 0.5,
  logs: true,
};
const scrubber = { scrub, scrubLog };

describe.each([
  ["daemon", daemonInitOptions],
  ["browser", browserInitOptions],
] as const)("%sInitOptions", (service, build) => {
  test("holds settings and the service tag", () => {
    const o = build(base, scrubber);
    expect(o).toMatchObject({
      dsn: base.dsn,
      environment: "dev",
      tracesSampleRate: 0.5,
      enableLogs: true,
      sendDefaultPii: false,
      initialScope: { tags: { service } },
    });
    expect("release" in o).toBe(false);
    expect(build({ ...base, release: "1.2.3" }, scrubber).release).toBe("1.2.3");
  });

  // SDK 11 defaults to span streaming, which ignores `beforeSendTransaction` (the scrubber).
  test("sends spans as transactions so the scrubber runs", () => {
    expect(build(base, scrubber).traceLifecycle).toBe("static");
  });

  test("an error event without a type key is kept, not dropped", () => {
    const o = build(base, scrubber);
    // Real SDK events carry no `type` key at all (runtime shape of ErrorEvent).
    const event = { message: "boom", type: undefined };
    Reflect.deleteProperty(event, "type");
    expect(o.beforeSend(event)).toEqual({ message: "boom", type: undefined });
  });

  test("hooks scrub", () => {
    const o = build(base, scrubber);
    const extra = { prompt: "p" };
    const filtered = { prompt: "[Filtered]" };
    expect(o.beforeSend({ type: undefined, extra })).toEqual({ type: undefined, extra: filtered });
    expect(o.beforeSendTransaction({ type: "transaction", extra })).toEqual({
      type: "transaction",
      extra: filtered,
    });
    expect(o.beforeBreadcrumb({ message: "m", data: extra })).toEqual({
      message: "m",
      data: filtered,
    });
    expect(o.beforeSendLog({ level: "info", message: "m", attributes: extra })).toEqual({
      level: "info",
      message: "m",
      attributes: filtered,
    });
  });
});
