import { expect, test } from "bun:test";
import * as v from "valibot";
import { costsArgSchema } from "../../../apps/web/src/lib/features/usage/schemas/usage-query.schema.ts";
import { priceOverrideFormSchema } from "../../../apps/web/src/lib/features/usage/schemas/prices.schema.ts";
import { retentionFormSchema } from "../../../apps/web/src/lib/features/usage/schemas/retention.schema.ts";

const passes = (schema: v.GenericSchema, input: unknown) => v.safeParse(schema, input).success;

const costs = { window: "7d", timeZone: "UTC", groupBy: "day" };

test("costsArgSchema: valid arg passes; bad window, grouping and long time zone fail", () => {
  expect(passes(costsArgSchema, costs)).toBe(true);
  expect(passes(costsArgSchema, { ...costs, window: "1y" })).toBe(false);
  expect(passes(costsArgSchema, { ...costs, groupBy: "colour" })).toBe(false);
  expect(passes(costsArgSchema, { ...costs, timeZone: "x".repeat(65) })).toBe(false);
});

const rates = (input: unknown) => ({ input, output: 1, cacheRead: 1, cacheWrite: 1 });

test("priceOverrideFormSchema: type checks only", () => {
  expect(passes(priceOverrideFormSchema, { modelId: "a/b", rates: rates("1") })).toBe(false);
  expect(passes(priceOverrideFormSchema, { modelId: "", rates: rates(1) })).toBe(false);
  expect(passes(priceOverrideFormSchema, { modelId: "a/b", rates: rates(-1) })).toBe(true);
  expect(passes(priceOverrideFormSchema, { modelId: "a/b", rates: rates(0) })).toBe(true);
});

test("retentionFormSchema: needs expectedVersion; range is left to the service", () => {
  expect(passes(retentionFormSchema, { retentionDays: 30 })).toBe(false);
  expect(passes(retentionFormSchema, { expectedVersion: 1, retentionDays: 0 })).toBe(true);
});
