import { error } from "@sveltejs/kit";
import { command, form, getRequestEvent, query } from "$app/server";
import { ModelPoolsToken, PoolsStampsToken } from "#lib/server/composition/tokens.ts";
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
import { invalidIssues } from "./invalid-issues.ts";

const pools = () => getRequestEvent().locals.scope.resolve(ModelPoolsToken);

const view = () =>
  orchestratorProvidersView(pools(), getRequestEvent().locals.scope.resolve(PoolsStampsToken));

export const getOrchestratorProviders = query(async () => view());

/** Re-sets the page query so every mutation shows in the list. */
async function refreshed(): Promise<void> {
  getOrchestratorProviders().set(await view());
}

/** Registers a provider, or edits it when `originalId` is sent. */
export const saveOrchestratorProvider = form(providerFormSchema, async (data) => {
  const saved = await saveProvider(pools(), data);
  await refreshed();
  if (!saved.ok) invalidIssues(saved.error);
  return { saved: saved.value.id };
});

export const removeOrchestratorProvider = form(providerIdFormSchema, async ({ id }) => {
  const removed = await removeProvider(pools(), id);
  await refreshed();
  if (!removed.ok) invalidIssues(removed.error);
});

/** `_key` is never returned or echoed; the form result carries no field value. */
export const setOrchestratorProviderKey = form(
  providerKeyFormSchema,
  async ({ providerId, _key }) => {
    const set = await setProviderKey(pools(), providerId, _key);
    await refreshed();
    if (!set.ok) invalidIssues(set.error);
  },
);

export const clearOrchestratorProviderKey = form(
  providerClearKeyFormSchema,
  async ({ providerId }) => {
    const cleared = await clearProviderKey(pools(), providerId);
    await refreshed();
    if (!cleared.ok) invalidIssues(cleared.error);
  },
);

export const addOrchestratorPoolModel = form(poolModelAddFormSchema, async ({ modelId, notes }) => {
  const added = await addPoolModel(pools(), modelId, notes);
  await refreshed();
  if (!added.ok) invalidIssues(added.error);
});

export const removeOrchestratorPoolModel = form(poolModelRemoveFormSchema, async ({ modelId }) => {
  const removed = await removePoolModel(pools(), modelId);
  await refreshed();
  if (!removed.ok) invalidIssues(removed.error);
});

/** Lists candidate models of a provider; changes nothing. A refusal is a 400 with its message. */
export const discoverOrchestratorModels = command(discoverArgumentSchema, async (providerId) => {
  const found = await discoverModels(pools(), providerId);
  // `invalid()` is for forms; a command refusal carries its message as a 400.
  if (!found.ok) error(400, found.error.map((i) => i.message).join(" "));
  return [...found.value];
});
