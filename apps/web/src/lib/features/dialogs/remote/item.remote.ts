import { getRequestEvent, query } from "$app/server";
import { appScope } from "#lib/server/composition/app-scope.ts";
import { DialogItemSourcesToken } from "#lib/server/composition/tokens.ts";
import { dialogRefSchema, watchArgsSchema } from "../schemas/dialog-ref.schema.ts";
import { loadItem, stackVersions } from "../server/item.service.ts";
import { createStreamSlots } from "../server/stream-slots.ts";

const slots = createStreamSlots();

async function* releasedSlot(): AsyncGenerator<Readonly<Record<string, string | null>>> {
  yield {};
}

export const getItem = query(dialogRefSchema, async (ref) =>
  loadItem(getRequestEvent().locals.scope.resolve(DialogItemSourcesToken), ref),
);

/**
 * Live versions of the given items keyed by `formatDialogRef` (`null` once gone). The stack watches
 * its dialogs in chunks of up to 32 refs, one stream per chunk rather than one per dialog, so a deep
 * stack does not use up the browser's connections. The client reloads `getItem`
 * when a version changes. A stream of a newer stack generation supersedes the stream of its slot,
 * which then ends: the client cannot close a live query, so the server releases the connection.
 */
export const watchItems = query.live(watchArgsSchema, async ({ slot, gen, refs }) => {
  // Read the abort signal before the first await: the request event is gone afterwards.
  const stop = slots.claim(slot, gen, getRequestEvent().request.signal);
  // An empty claim only releases the slot: it ends the stream it supersedes and itself at once.
  if (refs.length === 0) return releasedSlot();
  const sources = (await appScope()).resolve(DialogItemSourcesToken);
  return stackVersions(sources, refs, stop);
});
