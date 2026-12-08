import type { TraceData } from "./sentry-api.ts";
import type { TelemetrySettings } from "./settings.ts";

const escapeAttr = (v: string): string =>
  v
    .replaceAll("&", "&amp;")
    .replaceAll('"', "&quot;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;");

/** Page `<head>` fragment: browser telemetry config (JSON, `<` escaped) plus trace meta tags. */
export function renderPageHead(s: TelemetrySettings, trace: TraceData): string {
  const { dsn, environment, release, tracesSampleRate, logs } = s;
  const json = JSON.stringify({ dsn, environment, release, tracesSampleRate, logs }).replaceAll(
    "<",
    "\\u003c",
  );
  const meta = (name: string, value: string | undefined): string =>
    value === undefined ? "" : `<meta name="${name}" content="${escapeAttr(value)}">`;
  return (
    `<script type="application/json" id="livespec-telemetry">${json}</script>` +
    meta("sentry-trace", trace["sentry-trace"]) +
    meta("baggage", trace.baggage)
  );
}
