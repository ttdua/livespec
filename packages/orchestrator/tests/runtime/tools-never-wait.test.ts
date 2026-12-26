import { afterEach, expect, test } from "bun:test";
import { BACKGROUND_CONTEXT as ctx } from "@earendil-works/chord/context";
import { fauxAssistantMessage, fauxToolCall } from "@earendil-works/pi-ai/providers/faux";
import { LiveDoc, ToolResultEntry } from "@earendil-works/pi-durable";
import { P1 } from "../testing/testbed.ts";
import { setupRuntime, type RuntimeKit } from "../testing/runtime-kit.ts";

let kit: RuntimeKit | undefined;
afterEach(async () => {
  await kit?.dispose();
  kit = undefined;
});

const calls: readonly (readonly [string, Parameters<typeof fauxToolCall>[1]])[] = [
  ["get_status", {}],
  ["read_item", { reference: "ref:change/c1@1" }],
  ["search_project", { query: "cap" }],
  ["read_forge", { item: "issue", number: 1 }],
  ["post_chat_message", { text: "Looking at it." }],
  ["run_user_command", { messageId: "msg-1", action: "pause", target: "ref:change/c1@1" }],
  [
    "request_scope_decision",
    {
      messageId: "msg-1",
      target: "ref:change/c1@1",
      ask: "Amend or open a new change?",
      whyNow: "The plan is approved",
      amendCost: "Replans c1",
      newChangeCost: "A second change to review",
    },
  ],
  [
    "route_message",
    { messageId: "msg-1", decision: "command", reason: "pause", evidence: ["pause c1"] },
  ],
  [
    "ask_clarification",
    {
      messageId: "msg-2",
      question: "Where should this go?",
      choices: [{ decision: "attach", target: "ref:change/c1@1" }, { decision: "reply" }],
    },
  ],
];

test("Run ends after the tools return", async () => {
  kit = await setupRuntime();
  kit.changes.add({ id: "c1", projectId: P1, stage: "started", mainSession: "s1" });
  expect(
    kit.registry
      .list("orchestrator")
      .map((t) => t.name)
      .toSorted(),
  ).toEqual(calls.map(([name]) => name).toSorted());
  kit.model.faux.setResponses([
    ...calls.map(([name, args]) =>
      fauxAssistantMessage(fauxToolCall(name, args), { stopReason: "toolUse" }),
    ),
    fauxAssistantMessage("done"),
  ]);
  await kit.post("pause c1", "k1");
  await kit.post("limit the logins", "k2");
  const c = await kit.runtime.conversationFor(P1);
  await c.waitForIdle(ctx);

  expect(kit.toolCalls.map((call) => call.name)).toEqual(calls.map(([name]) => name));
  const results = (await c.entries({ order: "ascending" }, 200, undefined, ctx)).items.filter((e) =>
    ToolResultEntry.is(e),
  );
  expect(results).toHaveLength(calls.length);
  expect((await kit.chat.unsettledQuestions(P1)).map((q) => q.question?.messageId)).toEqual([
    "msg-2",
  ]);
  const live = await kit.runtime.harness.snapshot(LiveDoc, c.id, ctx);
  expect(live?.run).toBeUndefined();
  expect(live?.runFailure).toBeUndefined();
  const inspection = await kit.runtime.harness.inspect(ctx);
  expect(inspection.tasks.map((t) => t.state.kind)).toEqual([]);
  expect(inspection.submissions).toEqual([]);
});
