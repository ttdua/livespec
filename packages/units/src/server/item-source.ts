import type { DomainEvent } from "@livespec/contracts";
import type { IndexOp, ItemSource } from "@livespec/references/server";
import type { Kysely } from "kysely";
import type { Unit, UnitPlan } from "../domain/unit.ts";
import { sqliteUnitRepositories } from "../store/index.ts";
import type { UnitsTables } from "../store/schema.ts";

const upsert = (plan: UnitPlan, unit: Unit, at: Date): IndexOp => ({
  op: "upsert",
  item: {
    kind: "unit",
    id: unit.id,
    version: plan.version,
    title: unit.name,
    path: "",
    text: [unit.contract.verify, ...unit.contract.files].join("\n"),
    state: unit.dropped ? "dropped" : "active",
    open: !unit.dropped,
    updatedAt: at,
  },
});

/** Every unit of the changed plan; units are never deleted, a dropped one is closed. */
async function read(db: Kysely<UnitsTables>, event: DomainEvent): Promise<readonly IndexOp[]> {
  if (event.type !== "units.changed") return [];
  const repo = sqliteUnitRepositories(db);
  const plan = await repo.plan(event.payload.changeId);
  if (plan === undefined) return [];
  const units = await repo.units(plan.changeId);
  return units.map((unit) => upsert(plan, unit, event.occurredAt));
}

/** Makes units referenceable: kind `unit`, title = name, text = Verify and files. */
export const unitItemSource: ItemSource<UnitsTables> = {
  name: "units",
  eventTypes: ["units.changed"],
  read,
};
