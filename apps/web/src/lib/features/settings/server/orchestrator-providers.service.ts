import { err, ok, type Async, type DomainError, type Result } from "@livespec/contracts";
import type {
  DiscoveredModel,
  OrchestratorModel,
  OrchestratorProvider,
  ProviderView,
} from "@livespec/model-pools";
import type { ModelPools } from "@livespec/model-pools/server";
import {
  listedIssues,
  providerIssues,
  type FormIssue,
  type ListedIssue,
} from "../domain/messages.ts";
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

/** The rows the form still has, each with the index it was submitted under. */
const presentRows = <T>(rows: readonly (T | undefined)[]): { index: number; row: T }[] =>
  rows.flatMap((row, index) => (row === undefined ? [] : [{ index, row }]));

/** The wire input of the domain validator: the header list becomes a record. */
export function providerInputOf(form: ProviderForm): Record<string, unknown> {
  if (form.kind === "builtin") return { kind: "builtin", id: form.id, name: form.name };
  return {
    kind: "custom",
    id: form.id,
    name: form.name,
    wire: form.wire,
    baseUrl: form.baseUrl,
    auth: form.auth,
    keyHeader: form.keyHeader,
    headers: Object.fromEntries(presentRows(form.headers).map(({ row }) => [row.name, row.value])),
    models: presentRows(form.models).map(({ row }) => row),
  };
}

/** The validator's path as a path of the form, whose rows keep their index when others are removed. */
function formPath(path: string, form: ProviderForm): string {
  const header = presentRows(form.headers).find(({ row }) => path === `headers.${row.name}`);
  if (header !== undefined) return `headers.${header.index}.name`;
  const [list, position, ...rest] = path.split(".");
  const model = list === "models" ? presentRows(form.models)[Number(position)] : undefined;
  return model === undefined ? path : ["models", model.index, ...rest].join(".");
}

function onFormRows(error: DomainError<string>, form: ProviderForm): DomainError<string> {
  const issues: ListedIssue[] = listedIssues(error).map(({ path, message }) => ({
    path: formPath(path, form),
    message,
  }));
  return issues.length === 0 ? error : { ...error, details: { ...error.details, issues } };
}

/** Header names are case-insensitive, and the record of the validator holds each once. */
function repeatedHeaders({ headers }: ProviderForm): FormIssue[] {
  const seen = new Set<string>();
  return presentRows(headers).flatMap(({ index, row }) => {
    const name = row.name.toLowerCase();
    if (!seen.has(name)) {
      seen.add(name);
      return [];
    }
    return [{ path: ["headers", String(index), "name"], message: "is declared twice" }];
  });
}

const RENAME_MESSAGE = "Renaming a provider is not supported; remove it and add a new one.";

/** Registers the provider, or edits it when `originalId` is given. */
export async function saveProvider(
  pools: Pick<Pools, "registerProvider" | "editProvider">,
  form: ProviderForm,
): Promise<Result<OrchestratorProvider, FormIssue[]>> {
  if (form.originalId !== undefined && form.originalId !== form.id) {
    return err([{ path: ["id"], message: RENAME_MESSAGE }]);
  }
  const repeated = repeatedHeaders(form);
  if (repeated.length > 0) return err(repeated);
  const input = providerInputOf(form);
  const saved = await (form.originalId === undefined
    ? pools.registerProvider(input)
    : pools.editProvider(input));
  return saved.ok ? saved : err(providerIssues(onFormRows(saved.error, form)));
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
