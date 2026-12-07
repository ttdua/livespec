import { dev } from "$app/env";
import { loadAppConfig, readProcessInput } from "@livespec/config";
import type { Scope } from "@livespec/di";
import type { Handle, HandleServerError } from "@sveltejs/kit/hooks";
import { currentApp } from "#lib/server/composition/app-holder.ts";
import { createHandle, reportServerError } from "#lib/server/composition/request.ts";
// Kit 3 emits a remote endpoint only for `.remote` files in the server module graph; no page
// imports this one (D12: no page control), so it is pulled in here.
import "./routes/telemetry.remote.ts";

const DEV_KEY = Symbol.for("livespec.app.dev");
type DevHolder = { [DEV_KEY]?: Promise<Scope> };

async function composeForDev(): Promise<Scope> {
  const { composeApp } = await import("#lib/server/composition/compose.ts");
  // The dev server's own argv (e.g. `dev`) would fail strict parsing.
  const input = readProcessInput();
  return composeApp(await loadAppConfig({ ...input, argv: [] }), { home: input.home });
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

/** Reports unexpected errors on the active request span (capture + error log); see `reportServerError`. */
export const handleError: HandleServerError = (caught) => reportServerError(caught);
