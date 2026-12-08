import { err, ok, type Async, type Tracer } from "@livespec/contracts";
import { validateAlias, validateOverride } from "../domain/price-validation.ts";
import type { ModelAlias, PriceOverride } from "../domain/prices.ts";
import { PriceRepository } from "../store/index.ts";
import type { UsageDeps } from "./deps.ts";
import { traced } from "@livespec/contracts/app";

export type UsagePrices = {
  list(): Promise<{ overrides: readonly PriceOverride[]; aliases: readonly ModelAlias[] }>;
  setOverride(raw: unknown): Async<PriceOverride, "invalid-price">;
  removeOverride(modelId: string): Promise<boolean>;
  setAlias(raw: unknown): Async<ModelAlias, "invalid-price">;
  removeAlias(from: string): Promise<boolean>;
};

const tracedFlag = (tracer: Tracer, name: string, fn: () => Promise<boolean>) =>
  tracer.span(name, fn);

export function createUsagePrices(deps: UsageDeps): UsagePrices {
  const repo = new PriceRepository(deps.db);
  return {
    async list() {
      const book = await repo.book();
      return {
        overrides: [...book.overrides]
          .map(([modelId, rates]) => ({ modelId, rates }))
          .sort((a, b) => a.modelId.localeCompare(b.modelId)),
        aliases: [...book.aliases]
          .map(([from, to]) => ({ from, to }))
          .sort((a, b) => a.from.localeCompare(b.from)),
      };
    },
    setOverride: (raw) =>
      traced(deps.tracer, "usage.set-price-override", {}, async () => {
        const checked = validateOverride(raw);
        if (!checked.ok) return err(checked.error);
        await repo.setOverride(checked.value, deps.clock.now());
        return ok(checked.value);
      }),
    removeOverride: (modelId) =>
      tracedFlag(deps.tracer, "usage.remove-price-override", () =>
        repo.removeOverride(modelId.trim()),
      ),
    setAlias: (raw) =>
      traced(deps.tracer, "usage.set-model-alias", {}, async () => {
        const checked = validateAlias(raw);
        if (!checked.ok) return err(checked.error);
        await repo.setAlias(checked.value, deps.clock.now());
        return ok(checked.value);
      }),
    removeAlias: (from) =>
      tracedFlag(deps.tracer, "usage.remove-model-alias", () => repo.removeAlias(from.trim())),
  };
}
