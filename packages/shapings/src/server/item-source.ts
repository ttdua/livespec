import { EVENT_TYPES, type DomainEvent } from "@livespec/contracts";
import type { IndexOp, ItemSource } from "@livespec/references/server";
import { latestSources } from "../domain/context.ts";
import { referenceVersion } from "../domain/reference-version.ts";
import type { Finding, Shaping, ShapingSource } from "../domain/shaping.ts";
import { sqliteShapingRepositories } from "../store/index.ts";
import type { ShapingsDb } from "../store/schema.ts";

function stateOf({ state }: Shaping): string {
  return state.stage === "active" && state.review !== undefined ? "in review" : state.stage;
}

const textOf = (sources: readonly ShapingSource[], findings: readonly Finding[]): string =>
  [
    ...latestSources(sources).flatMap((s) => (s.kind === "issue" ? [s.title] : [])),
    ...findings.map((f) => f.claim),
  ].join("\n");

/** Reads the changed rows inside the unit that recorded the event, so they are already updated. */
async function read(
  db: Parameters<typeof sqliteShapingRepositories>[0],
  event: DomainEvent,
): Promise<readonly IndexOp[]> {
  if (!event.type.startsWith("shaping.")) return [];
  if (!("shapingId" in event.payload)) return [];
  const repo = sqliteShapingRepositories(db);
  const shaping = await repo.get(event.payload.shapingId);
  if (shaping === undefined) return [];
  const [sources, findings, steps] = await Promise.all([
    repo.sources(shaping.id),
    repo.findings(shaping.id),
    repo.timeline(shaping.id),
  ]);
  return [
    {
      op: "upsert",
      item: {
        kind: "shaping",
        id: shaping.id,
        version: referenceVersion(steps),
        title: shaping.title,
        path: "",
        text: textOf(sources, findings),
        state: stateOf(shaping),
        open: shaping.state.stage === "queued" || shaping.state.stage === "active",
        updatedAt: event.occurredAt,
      },
    },
  ];
}

/** Makes Shapings referenceable: kind `shaping`, title = title, text = issue titles and claims. */
export const shapingItemSource: ItemSource<ShapingsDb> = {
  name: "shapings",
  eventTypes: EVENT_TYPES.filter((type) => type.startsWith("shaping.")),
  read,
};
