import { form, getRequestEvent, query, requested } from "$app/server";
import { UsagePricesToken } from "#lib/server/composition/tokens.ts";
import { invalidFromDomain } from "#lib/server/remote/domain-error.ts";
import {
  modelAliasFormSchema,
  priceOverrideFormSchema,
  removeAliasFormSchema,
  removePriceFormSchema,
} from "../schemas/prices.schema.ts";
import { getUsageCosts, getWorkflowMetrics } from "./usage.remote.ts";

const COSTS_REFRESH_LIMIT = 16;
const METRICS_REFRESH_LIMIT = 4;

const prices = () => getRequestEvent().locals.scope.resolve(UsagePricesToken);

export const getUsagePrices = query(async () => prices().list());

/** Prices change every cost: set the list and refresh the cost and metrics instances the page asked for. */
async function pricesChanged(): Promise<void> {
  getUsagePrices().set(await prices().list());
  await requested(getUsageCosts, COSTS_REFRESH_LIMIT).refreshAll();
  await requested(getWorkflowMetrics, METRICS_REFRESH_LIMIT).refreshAll();
}

export const setPriceOverride = form(priceOverrideFormSchema, async (data) => {
  const result = await prices().setOverride(data);
  if (!result.ok) invalidFromDomain(result.error);
  await pricesChanged();
});

export const removePriceOverride = form(removePriceFormSchema, async ({ modelId }) => {
  await prices().removeOverride(modelId);
  await pricesChanged();
});

export const setModelAlias = form(modelAliasFormSchema, async (data) => {
  const result = await prices().setAlias(data);
  if (!result.ok) invalidFromDomain(result.error);
  await pricesChanged();
});

export const removeModelAlias = form(removeAliasFormSchema, async ({ from }) => {
  await prices().removeAlias(from);
  await pricesChanged();
});
