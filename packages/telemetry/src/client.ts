import type * as SentrySvelteKit from "@sentry/sveltekit";
import * as v from "valibot";
import { browserInitOptions } from "./init-options.ts";
import { scrub, scrubLog } from "./scrub.ts";
import type { TelemetrySettings } from "./settings.ts";

export { FILTERED, scrub, scrubLog } from "./scrub.ts";
export type { TelemetrySettings } from "./settings.ts";

/** The subset of `@sentry/sveltekit` the browser uses. */
export type SentrySvelteKitModule = Pick<
  typeof SentrySvelteKit,
  "init" | "browserTracingIntegration" | "captureException"
>;

export type PageConfig = TelemetrySettings & { sentryTrace?: string; baggage?: string };

const CONFIG_ID = "livespec-telemetry";

/** The part of `Document` the page config is read from; a real `Document` satisfies it. */
export type PageDocument = {
  getElementById(id: string): { readonly textContent: string | null } | null;
  querySelector(selector: string): { getAttribute(name: string): string | null } | null;
};

const settingsSchema = v.object({
  dsn: v.pipe(v.string(), v.minLength(1)),
  environment: v.string(),
  release: v.optional(v.string()),
  tracesSampleRate: v.pipe(v.number(), v.finite()),
  logs: v.boolean(),
});

function metaContent(doc: PageDocument, name: string): string | undefined {
  return doc.querySelector(`meta[name="${name}"]`)?.getAttribute("content") ?? undefined;
}

/** Page settings plus trace meta; `undefined` when absent or malformed (never throws). */
export function readPageConfig(doc: PageDocument): PageConfig | undefined {
  const text = doc.getElementById(CONFIG_ID)?.textContent;
  if (text === undefined || text === null || text === "") return undefined;
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return undefined;
  }
  const parsed = v.safeParse(settingsSchema, raw);
  if (!parsed.success) return undefined;
  const { dsn, environment, release, tracesSampleRate, logs } = parsed.output;
  const settings: TelemetrySettings = { dsn, environment, release, tracesSampleRate, logs };
  const sentryTrace = metaContent(doc, "sentry-trace");
  const baggage = metaContent(doc, "baggage");
  return {
    ...settings,
    ...(sentryTrace === undefined ? {} : { sentryTrace }),
    ...(baggage === undefined ? {} : { baggage }),
  };
}

let started: SentrySvelteKitModule | undefined;

/**
 * Starts the browser SDK from the page settings; `false` without them or when the SDK fails to load or init.
 * The SDK's pageload span reads the page's `sentry-trace`/`baggage` meta tags itself.
 */
export async function startBrowserTelemetry(
  doc: PageDocument,
  deps: { load?: () => Promise<SentrySvelteKitModule> } = {},
): Promise<boolean> {
  const config = readPageConfig(doc);
  if (config === undefined) return false;
  try {
    const sentry = await (deps.load ?? (() => import("@sentry/sveltekit")))();
    sentry.init({
      ...browserInitOptions(config, { scrub, scrubLog }),
      integrations: [sentry.browserTracingIntegration()],
    });
    started = sentry;
    return true;
  } catch {
    // Telemetry must never break hydration.
    return false;
  }
}

/** Forwards to `captureException` once started; never throws. */
export function browserHandleError(error: unknown): void {
  try {
    started?.captureException(error);
  } catch {
    // Reporting is best effort.
  }
}
