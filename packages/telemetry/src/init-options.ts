import type { BunOptions } from "@sentry/bun";
import * as v from "valibot";
import type { TelemetrySettings } from "./settings.ts";

export type Scrubber = { scrub(v: unknown): unknown; scrubLog(l: unknown): unknown };

type Hook<K extends keyof BunOptions> = NonNullable<BunOptions[K]>;
type ErrorEvent = Parameters<Hook<"beforeSend">>[0];
type TransactionEvent = Parameters<Hook<"beforeSendTransaction">>[0];
type Breadcrumb = Parameters<Hook<"beforeBreadcrumb">>[0];
type SdkLog = Parameters<Hook<"beforeSendLog">>[0];

/**
 * The scrubber returns a rebuilt copy typed `unknown`; these schemas re-check the fields the SDK
 * relies on, so a hook returns a typed value or drops the item (`null`) instead of sending a
 * scrubbed value of unknown shape.
 */
const errorEventSchema = v.pipe(
  v.looseObject({ type: v.optional(v.undefined()) }),
  // Error events carry no `type` key at runtime; `ErrorEvent` types it as an explicit `undefined`.
  v.transform((event) => ({ ...event, type: undefined })),
);
const transactionEventSchema = v.looseObject({ type: v.literal("transaction") });
const breadcrumbSchema = v.looseObject({});
const logSchema = v.looseObject({
  level: v.picklist(["trace", "debug", "info", "warn", "error", "fatal"]),
  message: v.string(),
});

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
  beforeSend: (event: ErrorEvent) => ErrorEvent | null;
  beforeSendTransaction: (event: TransactionEvent) => TransactionEvent | null;
  beforeBreadcrumb: (crumb: Breadcrumb) => Breadcrumb | null;
  beforeSendLog: (log: SdkLog) => SdkLog | null;
};

/** A hook that scrubs its input and returns it only when the result still has the SDK's shape. */
function hook<S extends v.GenericSchema>(
  scrubber: (input: unknown) => unknown,
  schema: S,
): (input: unknown) => v.InferOutput<S> | null {
  return (input) => {
    const checked = v.safeParse(schema, scrubber(input));
    return checked.success ? checked.output : null;
  };
}

function initOptions(s: TelemetrySettings, x: Scrubber, service: string): InitOptions {
  const scrubEvent = (input: unknown) => x.scrub(input);
  return {
    dsn: s.dsn,
    environment: s.environment,
    ...(s.release === undefined ? {} : { release: s.release }),
    tracesSampleRate: s.tracesSampleRate,
    traceLifecycle: "static",
    enableLogs: s.logs,
    sendDefaultPii: false,
    initialScope: { tags: { service } },
    beforeSend: hook(scrubEvent, errorEventSchema),
    beforeSendTransaction: hook(scrubEvent, transactionEventSchema),
    beforeBreadcrumb: hook(scrubEvent, breadcrumbSchema),
    beforeSendLog: hook((log) => x.scrubLog(log), logSchema),
  };
}

export const daemonInitOptions = (s: TelemetrySettings, x: Scrubber): InitOptions =>
  initOptions(s, x, "daemon");
export const browserInitOptions = (s: TelemetrySettings, x: Scrubber): InitOptions =>
  initOptions(s, x, "browser");
