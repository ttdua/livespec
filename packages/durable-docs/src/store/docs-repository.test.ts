import { describe } from "bun:test";
import { sql } from "kysely";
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
});
