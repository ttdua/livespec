import { afterEach, describe, expect, test } from "bun:test";
import { BACKGROUND_CONTEXT as ctx } from "@earendil-works/chord/context";
import { fauxAssistantMessage } from "@earendil-works/pi-ai/providers/faux";
import { UserEntry, type Conversation } from "@earendil-works/pi-durable";
import { sql } from "kysely";
import { P1, P2, setupOrchestrator, type OrchestratorTestbed } from "../testing/testbed.ts";
import { setupRuntime, type RuntimeKit } from "../testing/runtime-kit.ts";

const EIGHT_TOOLS = [
  "get_status",
  "post_chat_message",
  "read_forge",
  "read_item",
  "request_scope_decision",
  "route_message",
  "run_user_command",
  "search_project",
];

async function userTexts(conversation: Conversation): Promise<string[]> {
  const page = await conversation.entries({ order: "ascending" }, 100, undefined, ctx);
  return page.items
    .filter((e) => UserEntry.is(e))
    .flatMap((e) => e.model ?? [])
    .flatMap((m) => (m.role === "user" && typeof m.content === "string" ? [m.content] : []));
}

let kit: RuntimeKit | undefined;
afterEach(async () => {
  await kit?.dispose();
  kit = undefined;
});

describe("orchestrator harness", () => {
  test("Shared file", async () => {
    kit = await setupRuntime({ script: [fauxAssistantMessage("ok")] });
    await kit.wake(P1, "hello");

    const plain = await setupOrchestrator();
    const application = await tableNames(plain.db);
    await plain.dispose();
    const names = await tableNames(kit.db);
    expect(names.filter((n) => n.startsWith("pi_")).length).toBeGreaterThan(0);
    expect(names.filter((n) => !n.startsWith("pi_"))).toEqual(application);
    expect(await kit.chat.conversationOf(P1)).toBeDefined();
  });

  test("Conversation survives a restart", async () => {
    kit = await setupRuntime({
      script: [fauxAssistantMessage("first answer"), fauxAssistantMessage("second answer")],
    });
    const first = await kit.wake(P1, "first wake");
    await kit.reopen();
    const second = await kit.wake(P1, "second wake");

    expect(second.id).toBe(first.id);
    expect(await userTexts(second)).toEqual(["first wake", "second wake"]);
  });

  test("Concurrent first wakes", async () => {
    kit = await setupRuntime();
    const runtime = kit.runtime;
    const [first, ...rest] = await Promise.all([
      runtime.conversationFor(P1),
      runtime.conversationFor(P1),
      runtime.conversationFor(P1),
    ]);
    expect(rest.map((c) => c.id)).toEqual([first.id, first.id]);
    const stored = await kit.chat.conversationOf(P1);
    expect(stored?.conversationId).toBe(String(first.id));

    const other = await runtime.conversationFor(P2);
    expect(other.id).not.toBe(first.id);
  });

  test("Only livespec tools", async () => {
    kit = await setupRuntime();
    const conversation = await kit.runtime.conversationFor(P1);
    const agent = await conversation.agent(ctx);

    expect(agent.tools.map((t) => t.name).toSorted()).toEqual(EIGHT_TOOLS);
    expect(agent.callable.map((t) => t.name).toSorted()).toEqual(EIGHT_TOOLS);
    for (const name of ["bash", "read", "write", "edit"]) {
      expect(agent.tools.map((t) => t.name)).not.toContain(name);
    }
    expect(agent.extensions.map((e) => e.name)).toEqual(["livespec-orchestrator"]);
    expect(
      kit.runtime.registry
        .snapshot()
        .installed()
        .map((e) => e.name),
    ).toEqual(["livespec-orchestrator"]);
  });
});

async function tableNames(db: OrchestratorTestbed["db"]): Promise<string[]> {
  const rows = await sql<{ name: string }>`
    select name from sqlite_master where type = 'table' order by name
  `.execute(db);
  return rows.rows.map((r) => r.name);
}
