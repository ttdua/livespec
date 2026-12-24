import { error } from "@sveltejs/kit";
import { command, form, getRequestEvent, query } from "$app/server";
import type { Result } from "@livespec/contracts";
import { ModelPoolsToken, PoolsStampsToken } from "#lib/server/composition/tokens.ts";
import type { FormIssue } from "../domain/messages.ts";
import {
  discoverArgumentSchema,
  poolModelAddFormSchema,
  poolModelRemoveFormSchema,
  providerClearKeyFormSchema,
  providerFormSchema,
  providerIdFormSchema,
  providerKeyFormSchema,
} from "../schemas/orchestrator-provider.schema.ts";
import {
  addPoolModel,
  clearProviderKey,
  discoverModels,
  orchestratorProvidersView,
  removePoolModel,
  removeProvider,
  saveProvider,
  setProviderKey,
} from "../server/orchestrator-providers.service.ts";
import { refuseUnlessGone } from "./invalid-issues.ts";

const pools = () => getRequestEvent().locals.scope.resolve(ModelPoolsToken);

const view = () =>
  orchestratorProvidersView(pools(), getRequestEvent().locals.scope.resolve(PoolsStampsToken));

export const getOrchestratorProviders = query(async () => view());

/** What a provider form answers: the saved id, or why the provider is gone. */
type Answer = { readonly saved?: string; readonly gone?: string };

/** Re-sets the page query, then answers a refusal as `refuseUnlessGone` does. */
async function refreshed(done: Result<unknown, FormIssue[]>): Promise<Answer | undefined> {
  getOrchestratorProviders().set(await view());
  return done.ok ? undefined : refuseUnlessGone(done.error);
}

/** Registers a provider, or edits it when `originalId` is sent. */
export const saveOrchestratorProvider = form(providerFormSchema, async (data): Promise<Answer> => {
  return (await refreshed(await saveProvider(pools(), data))) ?? { saved: data.id };
});

export const removeOrchestratorProvider = form(providerIdFormSchema, async ({ id }) => {
  return refreshed(await removeProvider(pools(), id));
});

/** `_key` is never returned or echoed; the form result carries no field value. */
export const setOrchestratorProviderKey = form(
  providerKeyFormSchema,
  async ({ providerId, _key }) => refreshed(await setProviderKey(pools(), providerId, _key)),
);

export const clearOrchestratorProviderKey = form(
  providerClearKeyFormSchema,
  async ({ providerId }) => refreshed(await clearProviderKey(pools(), providerId)),
);

export const addOrchestratorPoolModel = form(poolModelAddFormSchema, async ({ modelId, notes }) => {
  return refreshed(await addPoolModel(pools(), modelId, notes));
});

export const removeOrchestratorPoolModel = form(poolModelRemoveFormSchema, async ({ modelId }) => {
  return refreshed(await removePoolModel(pools(), modelId));
});

/** Lists candidate models of a provider; changes nothing. A refusal is a 400 with its message. */
export const discoverOrchestratorModels = command(discoverArgumentSchema, async (providerId) => {
  const found = await discoverModels(pools(), providerId);
  if (!found.ok) error(400, found.error.map((i) => i.message).join(" "));
  return [...found.value];
});
