import {
  getUsagePrices,
  removeModelAlias,
  removePriceOverride,
  setModelAlias,
  setPriceOverride,
} from "../remote/prices.remote.ts";
import type { UsagePage } from "./use-usage-page.svelte.ts";

type Enhanced<F extends { enhance: (...args: never[]) => unknown }> = ReturnType<F["enhance"]>;

export interface PriceForms {
  readonly prices: ReturnType<typeof getUsagePrices>;
  readonly overrideFields: typeof setPriceOverride.fields;
  readonly aliasFields: typeof setModelAlias.fields;
  readonly removeOverrideFields: typeof removePriceOverride.fields;
  readonly removeAliasFields: typeof removeModelAlias.fields;
  readonly overrideForm: Enhanced<typeof setPriceOverride>;
  readonly aliasForm: Enhanced<typeof setModelAlias>;
  readonly removeOverrideForm: Enhanced<typeof removePriceOverride>;
  readonly removeAliasForm: Enhanced<typeof removeModelAlias>;
}

/** Price forms: each submit refreshes the price list and the costs and metrics the page shows. */
export function usePriceForms(page: UsagePage): PriceForms {
  const queries = () => [getUsagePrices(), ...page.shown];
  return {
    get prices() {
      return getUsagePrices();
    },
    overrideFields: setPriceOverride.fields,
    aliasFields: setModelAlias.fields,
    removeOverrideFields: removePriceOverride.fields,
    removeAliasFields: removeModelAlias.fields,
    get overrideForm() {
      return setPriceOverride.enhance(async (form) => {
        if (await form.submit().updates(...queries())) form.element.reset();
      });
    },
    get aliasForm() {
      return setModelAlias.enhance(async (form) => {
        if (await form.submit().updates(...queries())) form.element.reset();
      });
    },
    get removeOverrideForm() {
      return removePriceOverride.enhance(async (form) => {
        await form.submit().updates(...queries());
      });
    },
    get removeAliasForm() {
      return removeModelAlias.enhance(async (form) => {
        await form.submit().updates(...queries());
      });
    },
  };
}
