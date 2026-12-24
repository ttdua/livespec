import { describe, expect, test } from "bun:test";
import { idOf } from "@livespec/contracts";
import { sql, type KyselyPlugin } from "kysely";
import type { OutboxTables } from "@livespec/store";
import { createTestStore } from "@livespec/store/testing";
import { docsRepositoryContract } from "../repository-contract.ts";
import { recordingProjector } from "../services/harness.ts";
import { createDocsRepository } from "../../src/store/docs-repository.ts";
import { docsMigrations, type DocsTables } from "../../src/store/schema.ts";

describe("Kysely DocsRepository", () => {
  docsRepositoryContract(async () => {
    const store = await createTestStore<DocsTables & OutboxTables>({ modules: [docsMigrations] });
    const received = recordingProjector(store.db);
    return {
      repo: createDocsRepository(store.db, { now: () => new Date(0) }),
      failVersionInsertFor: async (itemId) => {
        await sql`
          create trigger docs_test_fail before insert on docs_versions
          when NEW.item_id = ${sql.lit(itemId)}
          begin select raise(abort, 'injected'); end
        `.execute(store.db);
      },
      recorded: () => received,
      [Symbol.asyncDispose]: () => store.dispose(),
    };
  });

  test("openOps runs one statement", async () => {
    const store = await createTestStore<DocsTables & OutboxTables>({ modules: [docsMigrations] });
    try {
      let statements = 0;
      const counter: KyselyPlugin = {
        transformQuery: (a) => {
          statements += 1;
          return a.node;
        },
        transformResult: async (a) => a.result,
      };
      const repo = createDocsRepository(store.db.withPlugin(counter), { now: () => new Date(0) });
      await repo.transaction(async (tx) => {
        statements = 0;
        await tx.openOps(idOf("project", "p1"));
      });
      expect(statements).toBe(1);
    } finally {
      await store.dispose();
    }
  });

  test("histories runs one statement", async () => {
    const store = await createTestStore<DocsTables & OutboxTables>({ modules: [docsMigrations] });
    try {
      let statements = 0;
      const counter: KyselyPlugin = {
        transformQuery: (a) => {
          statements += 1;
          return a.node;
        },
        transformResult: async (a) => a.result,
      };
      const repo = createDocsRepository(store.db.withPlugin(counter), { now: () => new Date(0) });
      const ids = Array.from({ length: 20 }, (_, i) => idOf("doc", `d${i}`));
      await repo.transaction(async (tx) => {
        statements = 0;
        await tx.histories(idOf("project", "p1"), ids);
      });
      expect(statements).toBe(1);
    } finally {
      await store.dispose();
    }
  });

  test("a stored op with an unknown kind is refused, naming the item", async () => {
    const store = await createTestStore<DocsTables & OutboxTables>({ modules: [docsMigrations] });
    try {
      await sql`
        insert into docs_delta_ops (change_id, item_id, project_id, kind, op, seq)
        values ('c1', 'd1', 'p1', 'bogus', 'remove', 1)
      `.execute(store.db);
      const repo = createDocsRepository(store.db, { now: () => new Date(0) });
      await expect(repo.transaction((tx) => tx.openOps(idOf("project", "p1")))).rejects.toThrow(
        "corrupt docs_delta_ops row for item d1: unknown kind bogus",
      );
    } finally {
      await store.dispose();
    }
  });

  test("a stored item with an unknown kind is refused, naming the item", async () => {
    const store = await createTestStore<DocsTables & OutboxTables>({ modules: [docsMigrations] });
    try {
      await sql`pragma ignore_check_constraints = on`.execute(store.db);
      await sql`insert into docs_items (id, project_id, kind, created_at) values ('d1', 'p1', 'bogus', 0)`.execute(
        store.db,
      );
      await sql`
        insert into docs_versions (item_id, version, content, removed, change_id, created_at)
        values ('d1', 1, '{}', 0, 'c1', 0)
      `.execute(store.db);
      const repo = createDocsRepository(store.db, { now: () => new Date(0) });
      await expect(repo.transaction((tx) => tx.living(idOf("project", "p1")))).rejects.toThrow(
        "corrupt docs_items row for item d1: unknown kind bogus",
      );
    } finally {
      await store.dispose();
    }
  });

  test("a stored op with an unknown op is refused, naming the item", async () => {
    const store = await createTestStore<DocsTables & OutboxTables>({ modules: [docsMigrations] });
    try {
      await sql`pragma ignore_check_constraints = on`.execute(store.db);
      await sql`
        insert into docs_delta_ops (change_id, item_id, project_id, kind, op, seq)
        values ('c1', 'd1', 'p1', 'product', 'bogus', 1)
      `.execute(store.db);
      const repo = createDocsRepository(store.db, { now: () => new Date(0) });
      await expect(repo.transaction((tx) => tx.openOps(idOf("project", "p1")))).rejects.toThrow(
        "corrupt docs_delta_ops row for item d1: unknown op bogus",
      );
    } finally {
      await store.dispose();
    }
  });

  test("a stored lock with an unknown scope is refused, naming the lock", async () => {
    const store = await createTestStore<DocsTables & OutboxTables>({ modules: [docsMigrations] });
    try {
      await sql`pragma ignore_check_constraints = on`.execute(store.db);
      await sql`
        insert into docs_locks (project_id, lock_key, scope, change_id)
        values ('p1', 'k1', 'bogus', 'c1')
      `.execute(store.db);
      const repo = createDocsRepository(store.db, { now: () => new Date(0) });
      await expect(repo.transaction((tx) => tx.locks(idOf("project", "p1")))).rejects.toThrow(
        "corrupt docs_locks row for lock k1: unknown scope bogus",
      );
    } finally {
      await store.dispose();
    }
  });
});
