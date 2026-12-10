import { describe, expect, test } from "bun:test";
import { idOf } from "@livespec/contracts";
import { sql, type KyselyPlugin } from "kysely";
import type { OutboxTables } from "@livespec/store";
import { createTestStore } from "@livespec/store/testing";
import { docsRepositoryContract } from "../../test/repository-contract.ts";
import { createDocsRepository } from "./docs-repository.ts";
import { docsMigrations, type DocsTables } from "./schema.ts";

describe("Kysely DocsRepository", () => {
  docsRepositoryContract(async () => {
    const store = await createTestStore<DocsTables & OutboxTables>({ modules: [docsMigrations] });
    return {
      repo: createDocsRepository(store.db, { now: () => new Date(0) }),
      failVersionInsertFor: async (itemId) => {
        await sql`
          create trigger docs_test_fail before insert on docs_versions
          when NEW.item_id = ${sql.lit(itemId)}
          begin select raise(abort, 'injected'); end
        `.execute(store.db);
      },
      [Symbol.asyncDispose]: store.dispose,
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
});
