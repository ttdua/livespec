import type { DomainEvent } from "@livespec/contracts";
import type { IndexOp, ItemSource } from "@livespec/references/server";

/** The change whose creation indexes the fixture items. */
export const INDEX_FIXTURES_CHANGE = "index-fixtures";
/**
 * A capability (it has a dialog) and a scenario whose id names no requirement (it has none), both
 * with a real path.
 */
export const FIXTURE_CAPABILITY = { id: "cap-fixture", path: "src/limits/**" } as const;
export const FIXTURE_SCENARIO = { id: "sc-fixture", path: "src/limits/burst.test.ts" } as const;

const item = (kind: "capability" | "scenario", fixture: { id: string; path: string }, at: Date) =>
  ({
    op: "upsert",
    item: {
      kind,
      id: fixture.id,
      version: 1,
      title: `Fixture ${kind}`,
      path: fixture.path,
      text: "",
      state: "open",
      open: true,
      updatedAt: at,
    },
  }) as const satisfies IndexOp;

/**
 * Dev-only reference source: creating the change `index-fixtures` indexes one capability and one
 * scenario with a path, so the chip's path tooltip has something real to show.
 */
export const fixtureReferenceSource = <DB>(): ItemSource<DB> => ({
  name: "fixture-references",
  eventTypes: ["change.created"],
  read: async (_db, event: DomainEvent) =>
    event.type === "change.created" && event.payload.name === INDEX_FIXTURES_CHANGE
      ? [
          item("capability", FIXTURE_CAPABILITY, event.occurredAt),
          item("scenario", FIXTURE_SCENARIO, event.occurredAt),
        ]
      : [],
});
