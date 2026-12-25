import type { ProviderView } from "@livespec/model-pools";

export type BuiltinChoice = { readonly id: string; readonly name: string };

/** The built-in providers not listed yet; `chosen` stays offered when it gets listed meanwhile. */
export function availableBuiltins(
  choices: readonly BuiltinChoice[],
  providers: readonly Pick<ProviderView, "id">[],
  chosen?: string,
): readonly BuiltinChoice[] {
  const listed = new Set(providers.map((provider) => provider.id));
  return choices.filter(({ id }) => id === chosen || !listed.has(id));
}

/** The name for the built-in provider `id`: its own, unless the user typed `name`. */
export function nameAfterChoice(
  name: string,
  choices: readonly BuiltinChoice[],
  id: string,
): string {
  const untouched = name === "" || choices.some((choice) => choice.name === name);
  return untouched ? (choices.find((choice) => choice.id === id)?.name ?? "") : name;
}

/** The id a pool model has at its provider. */
export const poolModelName = (providerId: string, modelId: string): string =>
  modelId.slice(providerId.length + 1);

/** What can be done with a discovered model; a custom provider must declare it before it is added. */
export function discoveredAction(
  provider: ProviderView,
  modelId: string,
): "in-pool" | "add" | "declare" {
  const poolId = `${provider.id}/${modelId}`;
  if (provider.poolModels.some((model) => model.ref.modelId === poolId)) return "in-pool";
  const declared =
    provider.kind === "builtin" || provider.models.some((model) => model.id === modelId);
  return declared ? "add" : "declare";
}
