import { command, getRequestEvent, query } from "$app/server";
import { DialogDraftsToken } from "#lib/server/composition/tokens.ts";
import { draftKeySchema, saveDraftSchema } from "../schemas/draft.schema.ts";
import { readDraft } from "../server/draft.service.ts";

const drafts = () => getRequestEvent().locals.scope.resolve(DialogDraftsToken);

export const getDraft = query(draftKeySchema, async (key) => readDraft(drafts(), key));

export const saveDraft = command(saveDraftSchema, async ({ key, value }) => {
  await drafts().save(key, value);
  getDraft(key).set(value);
});

export const clearDraft = command(draftKeySchema, async (key) => {
  await drafts().clear(key);
  getDraft(key).set(null);
});
