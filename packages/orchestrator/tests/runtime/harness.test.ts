import { afterEach, describe, expect, test } from "bun:test";
import { BACKGROUND_CONTEXT as ctx } from "@earendil-works/chord/context";
import { Database } from "bun:sqlite";
import { existsSync } from "node:fs";
import {
  fauxAssistantMessage,
  fauxToolCall,
  type FauxResponseStep,
} from "@earendil-works/pi-ai/providers/faux";
import { UserEntry, type Conversation } from "@earendil-works/pi-durable";
import { sql } from "kysely";
import { P1, P2, setupOrchestrator, type OrchestratorTestbed } from "../testing/testbed.ts";
import { newMessage } from "../testing/repository-contract.ts";
import { ROUTER_1, setupRuntime, type RuntimeKit } from "../testing/runtime-kit.ts";

/** Tool rounds the scripted run takes while the test writes to the app store. */
const TOOL_ROUNDS = 6;
/** Most app writes the test makes during the run. */
const MAX_WRITES = 400;
/** A write yields to the event loop every this many writes. */
const YIELD_EVERY = 2;
/** The run and the writes must finish within this many milliseconds. */
const RUN_BUDGET_MS = 4000;
const TEST_TIMEOUT_MS = 30_000;

const NINE_TOOLS = [
  "ask_clarification",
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
  test("Separate file", async () => {
    kit = await setupRuntime({ script: [fauxAssistantMessage("ok")] });
    await kit.wake(P1, "hello");

    const plain = await setupOrchestrator();
    const application = await tableNames(plain.db);
    await plain.dispose();
    expect(await tableNames(kit.db)).toEqual(application);
    expect(existsSync(kit.piDbPath)).toBe(true);
    const piFile = new Database(kit.piDbPath, { readonly: true });
    try {
      const names = piFile
        .query<{ name: string }, []>("select name from sqlite_master where type = 'table'")
        .all()
        .map((r) => r.name);
      expect(names.length).toBeGreaterThan(0);
      expect(names.filter((n) => !n.startsWith("pi_"))).toEqual([]);
    } finally {
      piFile.close();
    }
    expect(await kit.chat.conversationOf(P1)).toBeDefined();
  });

  test(
    "App writes during a run do not block",
    async () => {
      const script: FauxResponseStep[] = [
        ...Array.from({ length: TOOL_ROUNDS }, () =>
          fauxAssistantMessage(fauxToolCall("get_status", {}), { stopReason: "toolUse" }),
        ),
        fauxAssistantMessage("done"),
      ];
      kit = await setupRuntime({ script });
      const k = kit;
      const conversation = await k.runtime.conversationFor(P1);
      await conversation.configure({ model: { provider: "faux", modelId: ROUTER_1 } }, ctx);
      const started = performance.now();
      const submission = await conversation.submit({ type: "input", content: "work" }, ctx);
      const state = { running: true };
      const run = submission.wait(ctx).finally(() => {
        state.running = false;
      });
      const failures: unknown[] = [];
      let writes = 0;
      while (state.running && writes < MAX_WRITES) {
        try {
          await k.chat.insert(newMessage(`w${writes}`));
          writes += 1;
        } catch (error) {
          failures.push(error);
          break;
        }
        if (writes % YIELD_EVERY === 0) await new Promise((resolve) => setImmediate(resolve));
      }
      await run;
      expect(failures).toEqual([]);
      expect(writes).toBeGreaterThan(0);
      expect(performance.now() - started).toBeLessThan(RUN_BUDGET_MS);
    },
    TEST_TIMEOUT_MS,
  );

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

    expect(agent.tools.map((t) => t.name).toSorted()).toEqual(NINE_TOOLS);
    expect(agent.callable.map((t) => t.name).toSorted()).toEqual(NINE_TOOLS);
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
