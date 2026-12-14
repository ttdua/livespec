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
  readonly overrideForm: Enhanced<typeof setPriceOverride>;
  readonly aliasForm: Enhanced<typeof setModelAlias>;
  /** One form instance per row, so rows do not share fields or pending state. */
  removeOverride(modelId: string): RowForm;
  removeAlias(from: string): RowForm;
}

/** A per-row remove form: spread `form` on the `<form>` and `id` on its hidden input. */
export interface RowForm {
  readonly form: object;
  readonly id: object;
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
    removeOverride(modelId) {
      const row = removePriceOverride.for(modelId);
      return {
        id: row.fields.modelId.as("hidden", modelId),
        form: row.enhance(async (form) => {
          await form.submit().updates(...queries());
        }),
      };
    },
    removeAlias(from) {
      const row = removeModelAlias.for(from);
      return {
        id: row.fields.from.as("hidden", from),
        form: row.enhance(async (form) => {
          await form.submit().updates(...queries());
        }),
      };
    },
  };
}
