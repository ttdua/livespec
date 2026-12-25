import type { DomainEvent } from "@livespec/contracts";
import { FORGE_ITEM_KINDS } from "@livespec/references";
import type { IndexOp, ItemSource } from "@livespec/references/server";
import type { Kysely } from "kysely";
import { sqliteForgeItemRepository } from "../store/forge-item-repository.ts";
import type { ForgeItemsTables } from "../store/schema.ts";

async function read(db: Kysely<ForgeItemsTables>, event: DomainEvent): Promise<readonly IndexOp[]> {
  if (event.type !== "forge-item.changed") return [];
  const { number } = event.payload;
  const { copies } = await sqliteForgeItemRepository(db).find(event.projectId, [number]);
  const copy = copies.get(number);
  if (copy === undefined) return [];
  const id = String(number);
  const stale = FORGE_ITEM_KINDS.filter((kind) => kind !== copy.kind);
  return [
    ...stale.map((kind): IndexOp => ({ op: "remove", kind, id })),
    {
      op: "upsert",
      item: {
        kind: copy.kind,
        id,
        version: copy.version,
        title: copy.title,
        path: `#${id}`,
        text: copy.body,
        state: copy.state,
        open: copy.state === "open",
        updatedAt: event.occurredAt,
      },
    },
  ];
}

/** Keeps the reference index equal to the stored copies of issues and pull requests. */
export const forgeItemSource: ItemSource<ForgeItemsTables> = {
  name: "forge-items",
  eventTypes: ["forge-item.changed"],
  read,
};
