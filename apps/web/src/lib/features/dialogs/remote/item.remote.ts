import { getRequestEvent, query } from "$app/server";
import { appScope } from "#lib/server/composition/app-scope.ts";
import { DialogItemSourcesToken } from "#lib/server/composition/tokens.ts";
import { dialogRefSchema, dialogRefsSchema } from "../schemas/dialog-ref.schema.ts";
import { loadItem, stackVersions } from "../server/item.service.ts";

export const getItem = query(dialogRefSchema, async (ref) =>
  loadItem(getRequestEvent().locals.scope.resolve(DialogItemSourcesToken), ref),
);

/**
 * Live versions of the given items keyed by `formatDialogRef` (`null` once gone). The stack watches
 * its dialogs in chunks of up to 32 refs, one stream per chunk rather than one per dialog, so a deep
 * stack does not use up the browser's connections. The client reloads `getItem`
 * when a version changes.
 */
export const watchItems = query.live(dialogRefsSchema, async (refs) => {
  // Read the abort signal before the first await: the request event is gone afterwards.
  const abort = getRequestEvent().request.signal;
  const sources = (await appScope()).resolve(DialogItemSourcesToken);
  return stackVersions(sources, refs, abort);
});
