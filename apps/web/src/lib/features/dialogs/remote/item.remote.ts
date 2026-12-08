import { getRequestEvent, query } from "$app/server";
import { appScope } from "#lib/server/composition/app-scope.ts";
import { DialogItemSourcesToken } from "#lib/server/composition/tokens.ts";
import { dialogRefSchema } from "../schemas/dialog-ref.schema.ts";
import { itemVersions, loadItem } from "../server/item.service.ts";

export const getItem = query(dialogRefSchema, async (ref) =>
  loadItem(getRequestEvent().locals.scope.resolve(DialogItemSourcesToken), ref),
);

/** Live version of an item (`null` once gone); the client reloads `getItem` when it changes. */
export const watchItem = query.live(dialogRefSchema, async (ref) => {
  // Read the abort signal before the first await: the request event is gone afterwards.
  const abort = getRequestEvent().request.signal;
  const sources = (await appScope()).resolve(DialogItemSourcesToken);
  return itemVersions(sources, ref, abort);
});
