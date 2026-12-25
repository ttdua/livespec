import { err, ok, type Async, type DomainError, type Result } from "@livespec/contracts";
import {
  validateProvider,
  type DiscoveredModel,
  type OrchestratorModel,
  type OrchestratorProvider,
  type ProviderView,
} from "@livespec/model-pools";
import type { ModelPools } from "@livespec/model-pools/server";
import {
  detailIssues,
  providerIssues,
  type FormIssue,
  type SettingsIssue,
} from "../domain/messages.ts";
import { originChanged } from "../domain/provider-origin.ts";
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
  | "findProvider"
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

/** The validator's path as paths of the form, whose rows keep their index when others are removed. */
function formPaths(path: string, form: ProviderForm): string[] {
  const headers = presentRows(form.headers).filter(({ row }) => path === `headers.${row.name}`);
  if (headers.length > 0) return headers.map(({ index }) => `headers.${index}.name`);
  const [list, position, ...rest] = path.split(".");
  const model = list === "models" ? presentRows(form.models)[Number(position)] : undefined;
  return [model === undefined ? path : ["models", model.index, ...rest].join(".")];
}

function onFormRows(error: DomainError<string>, form: ProviderForm): DomainError<string> {
  const issues: SettingsIssue[] = detailIssues(error).flatMap(({ path, message }) =>
    formPaths(path, form).map((formPath) => ({ path: formPath, message })),
  );
  return issues.length === 0 ? error : { ...error, details: { ...error.details, issues } };
}

/** Header names are case-insensitive; a missing name is left to the validator. */
function repeatedHeaders({ headers }: ProviderForm): FormIssue[] {
  const seen = new Set<string>();
  return presentRows(headers).flatMap(({ index, row }) => {
    const name = row.name.toLowerCase();
    if (name === "" || !seen.has(name)) {
      seen.add(name);
      return [];
    }
    return [{ path: ["headers", String(index), "name"], message: "is declared twice" }];
  });
}

const KEY_CLEARED_MESSAGE = "Any stored key for this provider was cleared.";
const RENAME_MESSAGE = "Renaming a provider is not supported; remove it and add a new one.";

type SavePools = Pick<
  Pools,
  | "registerProvider"
  | "editProvider"
  | "findProvider"
  | "clearProviderKey"
  | "builtinProviderChoices"
>;

/** What is wrong with the form itself, before anything stored is looked at. */
function formIssues(
  pools: Pick<Pools, "builtinProviderChoices">,
  form: ProviderForm,
  input: unknown,
): FormIssue[] {
  if (form.originalId !== undefined && form.originalId !== form.id) {
    return [{ path: ["id"], message: RENAME_MESSAGE }];
  }
  const builtinIds = new Set(pools.builtinProviderChoices().map(({ id }) => id));
  const valid = validateProvider(input, builtinIds);
  const invalid = valid.ok ? [] : providerIssues(onFormRows(valid.error, form));
  return [...repeatedHeaders(form), ...invalid];
}

/** Whether the stored provider may hold a key that no list shows and `form` has another origin. */
async function movesHiddenKey(
  pools: Pick<Pools, "findProvider">,
  { id, baseUrl }: ProviderForm,
): Promise<boolean> {
  const stored = await pools.findProvider(id);
  return (
    stored?.kind === "custom" &&
    stored.auth === "none" &&
    baseUrl !== undefined &&
    originChanged(stored.baseUrl, baseUrl)
  );
}

/**
 * Registers the provider, or edits it when `originalId` is given. An edit that moves a provider with
 * authentication `none` to another origin first clears the key it may still have; a refused clear
 * refuses the edit, and an edit refused after the clear says so unless the provider is gone.
 */
export async function saveProvider(
  pools: SavePools,
  form: ProviderForm,
): Promise<Result<OrchestratorProvider, FormIssue[]>> {
  const input = providerInputOf(form);
  const issues = formIssues(pools, form, input);
  if (issues.length > 0) return err(issues);
  const editing = form.originalId !== undefined;
  const clears = editing && (await movesHiddenKey(pools, form));
  if (clears) {
    const cleared = await refused(pools.clearProviderKey(form.id));
    if (!cleared.ok) return cleared;
  }
  const saved = await (editing ? pools.editProvider(input) : pools.registerProvider(input));
  if (saved.ok) return saved;
  const refusal = providerIssues(onFormRows(saved.error, form));
  const tellsOfClear = clears && !refusal.some((issue) => issue.gone);
  return err(tellsOfClear ? [...refusal, { path: [], message: KEY_CLEARED_MESSAGE }] : refusal);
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
