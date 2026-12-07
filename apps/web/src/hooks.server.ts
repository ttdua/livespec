import { dev } from "$app/env";
import { loadAppConfig, readProcessInput } from "@livespec/config";
import type { Scope } from "@livespec/di";
import type { Handle, HandleServerError } from "@sveltejs/kit/hooks";
import { currentApp } from "#lib/server/composition/app-holder.ts";
import { createHandle } from "#lib/server/composition/request.ts";
import { WebTelemetryToken } from "#lib/server/composition/tokens.ts";
// Kit 3 emits a remote endpoint only for `.remote` files in the server module graph; no page
// imports this one (D12: no page control), so it is pulled in here.
import "./routes/telemetry.remote.ts";

const DEV_KEY = Symbol.for("livespec.app.dev");
type DevHolder = { [DEV_KEY]?: Promise<Scope> };

async function composeForDev(): Promise<Scope> {
  const { composeApp } = await import("#lib/server/composition/compose.ts");
  // The dev server's own argv (e.g. `dev`) would fail strict parsing.
  return composeApp(await loadAppConfig({ ...readProcessInput(), argv: [] }));
}

function appOrDev(): Scope | Promise<Scope> {
  const app = currentApp();
  if (app !== undefined) return app;
  if (!dev) throw new Error("App container is not installed");
  const holder = globalThis as DevHolder;
  holder[DEV_KEY] ??= composeForDev();
  return holder[DEV_KEY];
}

export const handle: Handle = createHandle(appOrDev);

/**
 * Reports unexpected errors (and framework errors ≥ 500) on the active request span. App errors
 * thrown with `error()` are deliberate responses and are not reported. Must never throw.
 */
export const handleError: HandleServerError = (caught) => {
  if (caught.kind === "app") return;
  try {
    // `locals.scope` is unset when the error happens before the handle created the request scope.
    const scope = caught.event.locals.scope as Scope | undefined;
    const status = caught.kind === "unknown" ? undefined : caught.error.status;
    scope?.resolve(WebTelemetryToken).captureError(caught.error, status);
  } catch {
    // Reporting is best effort; kit's error response must not depend on it.
  }
};
