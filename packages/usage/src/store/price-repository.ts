import type { Kysely } from "kysely";
import type { ModelAlias, ModelRates, PriceBook, PriceOverride } from "../domain/prices.ts";
import type { UsageTables } from "./schema.ts";

type FlatRates = Omit<ModelRates, "tiers">;

/** Stores price overrides and model aliases. */
export class PriceRepository {
  constructor(private readonly db: Kysely<UsageTables>) {}

  async book(): Promise<PriceBook> {
    const prices = await this.db.selectFrom("usage_prices").selectAll().execute();
    const aliases = await this.db.selectFrom("usage_aliases").selectAll().execute();
    const overrides = new Map<string, FlatRates>(
      prices.map((p) => [
        p.model_id,
        { input: p.input, output: p.output, cacheRead: p.cache_read, cacheWrite: p.cache_write },
      ]),
    );
    return {
      overrides,
      aliases: new Map(aliases.map((a) => [a.from_model_id, a.to_model_id])),
    };
  }

  async setOverride(o: PriceOverride, at: Date): Promise<void> {
    const values = {
      model_id: o.modelId,
      input: o.rates.input,
      output: o.rates.output,
      cache_read: o.rates.cacheRead,
      cache_write: o.rates.cacheWrite,
      updated_at: at.getTime(),
    };
    await this.db
      .insertInto("usage_prices")
      .values(values)
      .onConflict((oc) => oc.column("model_id").doUpdateSet(values))
      .execute();
  }

  async removeOverride(modelId: string): Promise<boolean> {
    const r = await this.db
      .deleteFrom("usage_prices")
      .where("model_id", "=", modelId)
      .executeTakeFirst();
    return r.numDeletedRows > 0n;
  }

  async setAlias(a: ModelAlias, at: Date): Promise<void> {
    const values = { from_model_id: a.from, to_model_id: a.to, updated_at: at.getTime() };
    await this.db
      .insertInto("usage_aliases")
      .values(values)
      .onConflict((oc) => oc.column("from_model_id").doUpdateSet(values))
      .execute();
  }

  async removeAlias(from: string): Promise<boolean> {
    const r = await this.db
      .deleteFrom("usage_aliases")
      .where("from_model_id", "=", from)
      .executeTakeFirst();
    return r.numDeletedRows > 0n;
  }
}
