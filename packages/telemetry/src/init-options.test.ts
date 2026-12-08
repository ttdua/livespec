import { describe, expect, test } from "bun:test";
import { browserInitOptions, daemonInitOptions } from "./init-options.ts";
import { scrub, scrubLog } from "./scrub.ts";
import type { TelemetrySettings } from "./settings.ts";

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

  test("hooks scrub", () => {
    const o = build(base, scrubber);
    const input = { extra: { prompt: "p" } };
    const out = { extra: { prompt: "[Filtered]" } };
    expect(o.beforeSend(input)).toEqual(out);
    expect(o.beforeSendTransaction(input)).toEqual(out);
    expect(o.beforeBreadcrumb(input)).toEqual(out);
    expect(o.beforeSendLog({ body: "m", attributes: { prompt: "p" } })).toEqual({
      body: "m",
      attributes: { prompt: "[Filtered]" },
    });
  });
});
