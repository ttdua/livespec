import { getUsagePrices } from "../remote/prices.remote.ts";
import { getUsageSettings } from "../remote/usage-settings.remote.ts";
import { getUsageCosts } from "../remote/usage.remote.ts";

export interface UsagePage {
  readonly title: string;
  readonly remotes: readonly object[];
}

/** Stub, replaced by the page hook: keeps the three remote files reachable from the route. */
export function useUsagePage(): UsagePage {
  return { title: "Usage", remotes: [getUsageCosts, getUsagePrices, getUsageSettings] };
}
