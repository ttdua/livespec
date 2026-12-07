import { dev } from "$app/env";
import { loadAppConfig, readProcessInput } from "@livespec/config";
import type { Scope } from "@livespec/di";
import type { Handle } from "@sveltejs/kit/hooks";
import { currentApp } from "#lib/server/composition/app-holder.ts";
import { createHandle } from "#lib/server/composition/request.ts";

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
