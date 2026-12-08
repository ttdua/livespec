import { getRequestEvent, query } from "$app/server";
import { appScope } from "#lib/server/composition/app-scope.ts";
import { DialogItemSourcesToken } from "#lib/server/composition/tokens.ts";
import { dialogRefSchema, dialogRefsSchema } from "../schemas/dialog-ref.schema.ts";
import { loadItem, stackVersions } from "../server/item.service.ts";

export const getItem = query(dialogRefSchema, async (ref) =>
  loadItem(getRequestEvent().locals.scope.resolve(DialogItemSourcesToken), ref),
);

/**
 * Live versions of the stack's items keyed by `formatDialogRef` (`null` once gone); one stream per
 * stack keeps a deep stack from using up the browser's connections. The client reloads `getItem`
 * when a version changes.
 */
export const watchItems = query.live(dialogRefsSchema, async (refs) => {
  // Read the abort signal before the first await: the request event is gone afterwards.
  const abort = getRequestEvent().request.signal;
  const sources = (await appScope()).resolve(DialogItemSourcesToken);
  return stackVersions(sources, refs, abort);
});
