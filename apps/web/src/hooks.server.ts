import { dev } from "$app/env";
import { loadAppConfig, readProcessInput } from "@livespec/config";
import type { Scope } from "@livespec/di";
import type { Handle, HandleServerError } from "@sveltejs/kit/hooks";
import { appScope, setDevComposer } from "#lib/server/composition/app-scope.ts";
import { createHandle, reportServerError } from "#lib/server/composition/request.ts";
// Kit 3 emits a remote endpoint only for `.remote` files in the server module graph; no page
// imports this one (D12: no page control), so it is pulled in here.
import "./routes/telemetry.remote.ts";
// Same for the draft remotes: only product kinds import `useDialogDraft`, and none exists yet.
import "#lib/features/dialogs/remote/draft.remote.ts";

async function composeForDev(): Promise<Scope> {
  const { composeApp } = await import("#lib/server/composition/compose.ts");
  // The dev server's own argv (e.g. `dev`) would fail strict parsing.
  const input = readProcessInput();
  return composeApp(await loadAppConfig({ ...input, argv: [] }), { home: input.home });
}

if (dev) setDevComposer(composeForDev);

export const handle: Handle = createHandle(appScope);

/** Reports unexpected errors on the active request span (capture + error log); see `reportServerError`. */
export const handleError: HandleServerError = (caught) => reportServerError(caught);
