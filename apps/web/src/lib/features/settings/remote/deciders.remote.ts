import { form, getRequestEvent, query } from "$app/server";
import type { Result } from "@livespec/contracts";
import { DeciderListToken } from "#lib/server/composition/tokens.ts";
import type { FormIssue } from "../domain/messages.ts";
import {
  deciderEntrySchema,
  deciderIdSchema,
  deciderMoveSchema,
  deciderSwitchSchema,
  strategySchema,
} from "../schemas/decider.schema.ts";
import {
  decidersView,
  moveDecider as move,
  removeDecider as remove,
  saveDecider as save,
  setStrategy,
  switchDecider as turn,
} from "../server/deciders.service.ts";
import { refuseUnlessGone } from "./invalid-issues.ts";

const list = () => getRequestEvent().locals.scope.resolve(DeciderListToken);

export const getDeciders = query(async () => decidersView(list()));

/** What a decider form answers: the saved id, or why the entry is gone. */
type Answer = { readonly saved?: string; readonly gone?: string };

/** Re-sets the page query, then answers a refusal as `refuseUnlessGone` does. */
async function refreshed(done: Result<void, FormIssue[]>): Promise<Answer | undefined> {
  getDeciders().set(await decidersView(list()));
  return done.ok ? undefined : refuseUnlessGone(done.error);
}

/** `saveDecider.for("new" | "edit:<id>")`: adds, or edits when `originalId` is sent. */
export const saveDecider = form(deciderEntrySchema, async (data): Promise<Answer> => {
  return (await refreshed(await save(list(), data))) ?? { saved: data.id };
});

export const removeDecider = form(deciderIdSchema, async (data) => {
  return refreshed(await remove(list(), data));
});

export const switchDecider = form(deciderSwitchSchema, async (data) => {
  return refreshed(await turn(list(), data));
});

export const moveDecider = form(deciderMoveSchema, async (data) => {
  return refreshed(await move(list(), data));
});

export const setDeciderStrategy = form(strategySchema, async (data) => {
  return refreshed(await setStrategy(list(), data));
});
