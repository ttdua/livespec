import * as v from "valibot";

const costTargetSchema = v.object({ projectId: v.string(), changeId: v.string() });
const fixtureCostsSchema = v.object({
  cost: v.optional(costTargetSchema),
  workCosts: v.optional(v.array(v.object({ id: v.string(), ...costTargetSchema.entries }))),
});

export interface FixtureCosts {
  /** The change whose Cost group the item hosts. */
  readonly cost: v.InferOutput<typeof costTargetSchema> | undefined;
  /** One cost cell per related Work row that has a target. */
  readonly workCosts: readonly (v.InferOutput<typeof costTargetSchema> & { id: string })[];
}

/** Reads the cost targets of a fixture item body (the dialog stack hands the body over untyped). */
export function useFixtureCosts(body: () => unknown): FixtureCosts {
  const parsed = $derived(v.parse(fixtureCostsSchema, body()));
  return {
    get cost() {
      return parsed.cost;
    },
    get workCosts() {
      return parsed.workCosts ?? [];
    },
  };
}
