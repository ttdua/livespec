import { expect, test } from "bun:test";
import { idOf } from "@livespec/contracts";
import { CompiledQuery } from "kysely";
import { migrateToLatest, openStore, storeMigrations } from "@livespec/store";
import { createTestStore } from "@livespec/store/testing";
import { describeChatStoreContract, newMessage } from "../testing/repository-contract.ts";
import { sqliteChatStore } from "../../src/store/chat-repository.ts";
import { orchestratorMigrations } from "../../src/store/migrations.ts";
import type { OrchestratorDb } from "../../src/store/schema.ts";

describeChatStoreContract("sqlite", async () => {
  const store = await createTestStore<OrchestratorDb>({ modules: [orchestratorMigrations] });
  return { store: sqliteChatStore(store.db), dispose: () => store.dispose() };
});

test("a page runs two queries, and a restart keeps messages", async () => {
  const store = await createTestStore<OrchestratorDb>({ modules: [orchestratorMigrations] });
  try {
    let queries = 0;
    const db = store.db.withPlugin({
      transformQuery: (a) => {
        queries += 1;
        return a.node;
      },
      transformResult: async (a) => a.result,
    });
    const chat = sqliteChatStore(db);
    for (let i = 1; i <= 5; i++) {
      await chat.insert(
        newMessage(`k${i}`, { references: [{ kind: "change", id: "c1", version: 1 }] }),
      );
    }
    queries = 0;
    expect(await chat.page(idOf("project", "p1"), { limit: 20 })).toHaveLength(5);
    expect(queries).toBe(2);
    await chat.insertQuestion(newMessage("q", { author: "orchestrator" }), {
      messageId: "msg-1",
      attempt: 2,
      choices: [{ decision: "reply" }, { decision: "shape", title: "Limits" }],
    });
    queries = 0;
    const [newest] = await chat.page(idOf("project", "p1"), { limit: 20 });
    expect(newest?.question?.messageId).toBe("msg-1");
    expect(queries).toBe(2);
    const reopened = openStore<OrchestratorDb>(store.path);
    try {
      await migrateToLatest(reopened, [storeMigrations, orchestratorMigrations]);
      expect(await sqliteChatStore(reopened).get(idOf("project", "p1"), "msg-3")).toBeDefined();
    } finally {
      await reopened.destroy();
    }
  } finally {
    await store.dispose();
  }
});

test("Paged reads use the partial indexes", async () => {
  const store = await createTestStore<OrchestratorDb>({ modules: [orchestratorMigrations] });
  try {
    const plans: string[] = [];
    const db = store.db.withPlugin({
      transformQuery: (a) => {
        const compiled = store.db.getExecutor().compileQuery(a.node, a.queryId);
        if (compiled.sql.startsWith("select")) {
          plans.push(compiled.sql);
          explained.push(
            store.db.executeQuery(
              CompiledQuery.raw(`explain query plan ${compiled.sql}`, [...compiled.parameters]),
            ),
          );
        }
        return a.node;
      },
      transformResult: async (a) => a.result,
    });
    const explained: Promise<{ rows: unknown[] }>[] = [];
    const chat = sqliteChatStore(db);
    const p = idOf("project", "p1");
    const planFor = async (run: () => Promise<unknown>, needle: string) => {
      plans.length = 0;
      explained.length = 0;
      await run();
      const details = (await Promise.all(explained))
        .flatMap((r) => r.rows as { detail: string }[])
        .map((r) => r.detail);
      return details.filter((d) => d.includes(needle));
    };
    const page = { limit: 5, after: { projectId: p, seq: 1 } };
    expect(
      await planFor(() => chat.pendingThreadRepliesPage(page), "orchestrator_chat_unrouted"),
    ).not.toEqual([]);
    expect(
      await planFor(() => chat.routingCandidates(p, page), "orchestrator_chat_unrouted"),
    ).not.toEqual([]);
    expect(
      await planFor(() => chat.routingCandidates(p, page), "orchestrator_chat_handed_back"),
    ).not.toEqual([]);
    expect(
      await planFor(() => chat.unsettledQuestions(p), "orchestrator_clarifications_unsettled"),
    ).not.toEqual([]);
    expect(
      await planFor(() => chat.claimedQuestions(), "orchestrator_clarifications_unsettled"),
    ).not.toEqual([]);
    const pending = await planFor(() => chat.pendingSubmissions(p), "orchestrator_chat_");
    expect(
      pending.some(
        (d) =>
          d.includes("orchestrator_chat_unsubmitted") ||
          d.includes("orchestrator_chat_handed_back"),
      ),
    ).toBe(true);
  } finally {
    await store.dispose();
  }
});
