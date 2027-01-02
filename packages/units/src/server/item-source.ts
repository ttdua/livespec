import type { DomainEvent } from "@livespec/contracts";
import type { IndexOp, ItemSource } from "@livespec/references/server";
import type { Kysely } from "kysely";
import type { Unit } from "../domain/unit.ts";
import { sqliteUnitRepositories } from "../store/index.ts";
import type { UnitsTables } from "../store/schema.ts";

const upsert = (unit: Unit, at: Date): IndexOp => ({
  op: "upsert",
  item: {
    kind: "unit",
    id: unit.id,
    version: unit.version,
    title: unit.name,
    path: "",
    text: [unit.contract.verify, ...unit.contract.files].join("\n"),
    state: unit.dropped ? "dropped" : "active",
    open: !unit.dropped,
    updatedAt: at,
  },
});

/** Every unit of the changed plan, read with one query; units are never deleted, a dropped one is closed. */
async function read(db: Kysely<UnitsTables>, event: DomainEvent): Promise<readonly IndexOp[]> {
  if (event.type !== "units.changed") return [];
  const units = await sqliteUnitRepositories(db).units(event.payload.changeId);
  return units.map((unit) => upsert(unit, event.occurredAt));
}

/** Makes units referenceable: kind `unit`, title = name, text = Verify and files. */
export const unitItemSource: ItemSource<UnitsTables> = {
  name: "units",
  eventTypes: ["units.changed"],
  read,
};
