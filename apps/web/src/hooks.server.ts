import { dev } from "$app/env";
import { loadAppConfig, readProcessInput } from "@livespec/config";
import type { Scope } from "@livespec/di";
import type { Handle, HandleServerError } from "@sveltejs/kit/hooks";
import remoteFiles from "virtual:livespec/remote-files";
import { devAdapters } from "#dev-adapters";
import { appScope, setDevComposer } from "#lib/server/composition/app-scope.ts";
import { createHandle, reportServerError } from "#lib/server/composition/request.ts";
import { McpOriginToken } from "#lib/server/composition/tokens.ts";
// Kit 3 emits a remote endpoint only for `.remote` files in the server module graph; no page
// imports this one (D12: no page control), so it is pulled in here.
import "./routes/telemetry.remote.ts";
// The provider remote functions have no screen yet (no page imports them), so they are pulled in here.
import "#lib/features/settings/remote/orchestrator-providers.remote.ts";
// Likewise until the timeline dialogs are registered in `routes/dialog-kinds.ts`.
import "#lib/features/timelines/remote/timelines.remote.ts";

async function composeForDev(): Promise<Scope> {
  const { composeApp } = await import("#lib/server/composition/compose.ts");
  // The dev server's own argv (e.g. `dev`) would fail strict parsing.
  const input = readProcessInput();
  const devInput = { ...input, argv: [] };
  const {
    forge,
    forgeFactories,
    git,
    clock,
    environment,
    modelRegistry,
    orchestratorModelGuard,
    wrapProjects,
    holderSources,
    referenceSources,
    ...ui
  } = devAdapters.adapters(input.env);
  return composeApp(await loadAppConfig(devInput), {
    input: devInput,
    home: input.home,
    env: input.env,
    ui,
    ...(holderSources === undefined ? {} : { holderSources }),
    ...(referenceSources === undefined ? {} : { referenceSources }),
    ...(forge === undefined ? {} : { forge }),
    ...(forgeFactories === undefined ? {} : { forgeFactories }),
    ...(git === undefined ? {} : { git }),
    ...(clock === undefined ? {} : { clock }),
    ...(environment === undefined ? {} : { environment }),
    ...(modelRegistry === undefined ? {} : { modelRegistry }),
    ...(orchestratorModelGuard === undefined ? {} : { orchestratorModelGuard }),
    ...(wrapProjects === undefined ? {} : { wrapProjects }),
  });
}

if (dev) {
  setDevComposer(composeForDev);
}

const appHandle = createHandle(appScope, remoteFiles);

/**
 * The dev server has no daemon to hand the MCP origin to the session pool, so the first request's
 * origin is used (the holder ignores later sets). The built binary sets it in `onListening`.
 */
export const handle: Handle = async (input) => {
  if (dev) (await appScope()).resolve(McpOriginToken).set(new URL(input.event.request.url).origin);
  return appHandle(input);
};

/** Reports unexpected errors on the active request span (capture + error log); see `reportServerError`. */
export const handleError: HandleServerError = (caught) => reportServerError(caught);
