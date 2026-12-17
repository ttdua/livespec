import type { DomainEvent } from "@livespec/contracts";
import { EVENT_TYPES } from "@livespec/contracts";
import type { IndexOp, ItemSource } from "@livespec/references/server";
import type { Change } from "../domain/change.ts";
import { sqliteChangeRepositories } from "../store/index.ts";
import type { ChangesDb } from "../store/schema.ts";

function stateOf(change: Change): string {
  const { state } = change;
  if (state.stage === "not-started") return "not started";
  if (state.stage === "started") return state.paused ? "paused" : `phase ${state.phase.phaseId}`;
  return state.outcome.kind;
}

/** Reads the changed row inside the unit that recorded the event, so it is already updated. */
async function read(
  db: Parameters<typeof sqliteChangeRepositories>[0],
  event: DomainEvent,
): Promise<readonly IndexOp[]> {
  if (!event.type.startsWith("change.")) return [];
  if (!("changeId" in event.payload)) return [];
  const change = await sqliteChangeRepositories(db).get(event.payload.changeId);
  if (change === undefined) return [];
  return [
    {
      op: "upsert",
      item: {
        kind: "change",
        id: change.id,
        version: change.version,
        title: change.name,
        path: "",
        text: change.context.summary,
        state: stateOf(change),
        open: change.state.stage !== "closed",
        updatedAt: event.occurredAt,
      },
    },
  ];
}

/** Makes changes referenceable: kind `change`, title = name, text = context summary. */
export const changeItemSource: ItemSource<ChangesDb> = {
  name: "changes",
  eventTypes: EVENT_TYPES.filter((type) => type.startsWith("change.")),
  read,
};
