import { err, ok, type Async, type Result } from "@livespec/contracts";
import type {
  DiscoveredModel,
  OrchestratorModel,
  OrchestratorProvider,
  ProviderView,
} from "@livespec/model-pools";
import type { ModelPools } from "@livespec/model-pools/server";
import { providerIssues, type FormIssue } from "../domain/messages.ts";
import type { ProviderForm } from "../schemas/orchestrator-provider.schema.ts";
import type { PoolsStamps } from "./pools-stamps.ts";

export type OrchestratorProvidersView = {
  version: string;
  providers: readonly ProviderView[];
  builtin: readonly { id: string; name: string }[];
};

type Pools = Pick<
  ModelPools,
  | "registerProvider"
  | "editProvider"
  | "removeProvider"
  | "setProviderKey"
  | "clearProviderKey"
  | "discoverProviderModels"
  | "listProviders"
  | "builtinProviderChoices"
  | "addOrchestratorModel"
  | "removeOrchestratorModel"
>;

/**
 * One `listProviders` call whatever the number of providers. `version` is the orchestrator stamp
 * from before that call.
 */
export async function orchestratorProvidersView(
  pools: Pick<Pools, "listProviders" | "builtinProviderChoices">,
  stamps: Pick<PoolsStamps, "stamp">,
): Promise<OrchestratorProvidersView> {
  const version = stamps.stamp("orchestrator");
  return {
    version,
    providers: await pools.listProviders(),
    builtin: pools.builtinProviderChoices(),
  };
}

async function refused<T>(
  run: Async<T, string>,
  keyField: "id" | "providerId" = "id",
): Promise<Result<T, FormIssue[]>> {
  const result = await run;
  return result.ok ? ok(result.value) : err(providerIssues(result.error, keyField));
}

const nothing = <T, E extends string>(run: Async<T, E>): Async<void, E> =>
  run.then((r) => (r.ok ? ok(undefined) : r));

/** The wire input of the domain validator: the header list becomes a record. */
export function providerInputOf(form: ProviderForm): Record<string, unknown> {
  if (form.kind === "builtin") return { kind: "builtin", id: form.id, name: form.name };
  const headers: Record<string, string> = {};
  for (const { name, value } of form.headers) headers[name] = value;
  return {
    kind: "custom",
    id: form.id,
    name: form.name,
    wire: form.wire,
    baseUrl: form.baseUrl,
    auth: form.auth,
    keyHeader: form.keyHeader,
    headers,
    models: form.models,
  };
}

const RENAME_MESSAGE = "Renaming a provider is not supported; remove it and add a new one.";

/** Registers the provider, or edits it when `originalId` is given. */
export function saveProvider(
  pools: Pick<Pools, "registerProvider" | "editProvider">,
  form: ProviderForm,
): Promise<Result<OrchestratorProvider, FormIssue[]>> {
  if (form.originalId !== undefined && form.originalId !== form.id) {
    return Promise.resolve(err([{ path: ["id"], message: RENAME_MESSAGE }]));
  }
  const input = providerInputOf(form);
  return refused(
    form.originalId === undefined ? pools.registerProvider(input) : pools.editProvider(input),
  );
}

export const removeProvider = (pools: Pick<Pools, "removeProvider">, id: string) =>
  refused(pools.removeProvider(id));

/** The result never carries `key`; a refusal maps `provider-not-found` to `providerId`. */
export const setProviderKey = (
  pools: Pick<Pools, "setProviderKey">,
  providerId: string,
  key: string,
) => refused(pools.setProviderKey(providerId, key), "providerId");

export const clearProviderKey = (pools: Pick<Pools, "clearProviderKey">, providerId: string) =>
  refused(pools.clearProviderKey(providerId), "providerId");

export const addPoolModel = (
  pools: Pick<Pools, "addOrchestratorModel">,
  modelId: string,
  notes?: string,
): Promise<Result<OrchestratorModel, FormIssue[]>> =>
  refused(pools.addOrchestratorModel(modelId, notes));

export const removePoolModel = (pools: Pick<Pools, "removeOrchestratorModel">, modelId: string) =>
  refused(nothing(pools.removeOrchestratorModel(modelId)));

export const discoverModels = (
  pools: Pick<Pools, "discoverProviderModels">,
  providerId: string,
): Promise<Result<readonly DiscoveredModel[], FormIssue[]>> =>
  refused(pools.discoverProviderModels(providerId), "providerId");
