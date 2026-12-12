import type { TelemetrySettings } from "./settings.ts";

export type Scrubber = { scrub(v: unknown): unknown; scrubLog(l: unknown): unknown };

export type InitOptions = {
  dsn: string;
  environment: string;
  release?: string;
  tracesSampleRate: number;
  /** `static`: spans go out as transactions through `beforeSendTransaction` (SDK 11 default `stream` skips it). */
  traceLifecycle: "static";
  enableLogs: boolean;
  sendDefaultPii: false;
  initialScope: { tags: { service: string } };
  beforeSend: <T>(event: T) => T;
  beforeSendTransaction: <T>(event: T) => T;
  beforeBreadcrumb: <T>(crumb: T) => T;
  beforeSendLog: <T>(log: T) => T;
};

function initOptions(s: TelemetrySettings, x: Scrubber, service: string): InitOptions {
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- the scrubber is a structure-preserving deep copy; the SDK hooks need the event type back
  const scrubbed = <T>(v: T): T => x.scrub(v) as T;
  return {
    dsn: s.dsn,
    environment: s.environment,
    ...(s.release === undefined ? {} : { release: s.release }),
    tracesSampleRate: s.tracesSampleRate,
    traceLifecycle: "static",
    enableLogs: s.logs,
    sendDefaultPii: false,
    initialScope: { tags: { service } },
    beforeSend: scrubbed,
    beforeSendTransaction: scrubbed,
    beforeBreadcrumb: scrubbed,
    // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- the scrubber is a structure-preserving deep copy; the SDK hooks need the event type back
    beforeSendLog: <T>(log: T) => x.scrubLog(log) as T,
  };
}

export const daemonInitOptions = (s: TelemetrySettings, x: Scrubber): InitOptions =>
  initOptions(s, x, "daemon");
export const browserInitOptions = (s: TelemetrySettings, x: Scrubber): InitOptions =>
  initOptions(s, x, "browser");
