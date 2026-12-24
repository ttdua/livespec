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
import { invalidIssues } from "./invalid-issues.ts";

const list = () => getRequestEvent().locals.scope.resolve(DeciderListToken);

export const getDeciders = query(async () => decidersView(list()));

/** Re-sets the page query, after a refusal too, then shows the refusal on the form. */
async function refreshed(done: Result<void, FormIssue[]>): Promise<void> {
  getDeciders().set(await decidersView(list()));
  if (!done.ok) invalidIssues(done.error);
}

/** `saveDecider.for("new" | "edit:<id>")`: adds, or edits when `originalId` is sent. */
export const saveDecider = form(deciderEntrySchema, async (data) => {
  await refreshed(await save(list(), data));
  return { saved: data.id };
});

export const removeDecider = form(deciderIdSchema, async (data) => {
  await refreshed(await remove(list(), data));
});

export const switchDecider = form(deciderSwitchSchema, async (data) => {
  await refreshed(await turn(list(), data));
});

export const moveDecider = form(deciderMoveSchema, async (data) => {
  await refreshed(await move(list(), data));
});

export const setDeciderStrategy = form(strategySchema, async (data) => {
  await refreshed(await setStrategy(list(), data));
});
