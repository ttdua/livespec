import { command, getRequestEvent } from "$app/server";
import { WebTelemetryToken } from "#lib/server/composition/tokens.ts";

/**
 * Smoke-check hook: throws when telemetry is on so a real remote-function error reaches Sentry;
 * returns `false` when telemetry is off. No page control calls it.
 */
export const raiseTestError = command(async () => {
  if (getRequestEvent().locals.scope.resolve(WebTelemetryToken).enabled) {
    throw new Error("livespec telemetry test");
  }
  return false;
});
