import { expect, test } from "bun:test";
import type { DomainEvent } from "@livespec/contracts";
import type { Kysely } from "kysely";
import type { ReferencesTables } from "../../src/store/schema.ts";
import type { ItemSource } from "../../src/server/item-source.ts";
import { createReferencesProjector } from "../../src/server/projector.ts";

// The `@ts-expect-error` lines are the real checks: they run under `task lint:types`, not `bun test`.
type DocsTables = { docs: { id: string } };
type ForeignTables = { foreign: { id: string } };
type AppTables = ReferencesTables & DocsTables & { other: { n: number } };

const docsSource: ItemSource<DocsTables> = {
  name: "docs",
  eventTypes: ["change.created"],
  read: async (db: Kysely<DocsTables>, _event: DomainEvent) => {
    await db.selectFrom("docs").select("id").execute();
    return [];
  },
};

test("a source over its own tables joins an app that has them", () => {
  const projector = createReferencesProjector<AppTables>([docsSource], (db) => db);
  expect(projector.name).toBe("references");
});

test("a source cannot read tables the app does not have", () => {
  const foreignSource: ItemSource<ForeignTables> = {
    name: "foreign",
    eventTypes: [],
    read: async () => [],
  };
  // @ts-expect-error the app database has no `foreign` table
  const sources: readonly ItemSource<AppTables>[] = [foreignSource];
  expect(sources).toHaveLength(1);
});

test("a source cannot read tables outside its own", () => {
  const reader: ItemSource<DocsTables> = {
    name: "docs",
    eventTypes: [],
    read: async (db) => {
      // @ts-expect-error `reference_items` belongs to references, not to the docs source
      await db.selectFrom("reference_items").selectAll().execute();
      return [];
    },
  };
  expect(reader.name).toBe("docs");
});

test("the index is only reachable for an app that migrated the references tables", () => {
  // @ts-expect-error the app database lacks the references tables
  const projector = createReferencesProjector<DocsTables>([docsSource], (db) => db);
  expect(projector).toBeDefined();
});
