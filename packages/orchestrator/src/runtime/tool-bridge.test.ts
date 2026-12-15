import { afterEach, describe, expect, test } from "bun:test";
import { BACKGROUND_CONTEXT as ctx } from "@earendil-works/chord/context";
import { fauxAssistantMessage, fauxToolCall } from "@earendil-works/pi-ai/providers/faux";
import { ToolResultEntry } from "@earendil-works/pi-durable";
import { idOf } from "@livespec/contracts";
import { P1 } from "../testing/testbed.ts";
import { setupRuntime, type RuntimeKit } from "../testing/runtime-kit.ts";

let kit: RuntimeKit | undefined;
afterEach(async () => {
  await kit?.dispose();
  kit = undefined;
});

describe("tool bridge", () => {
  test("Tool call is audited", async () => {
    kit = await setupRuntime();
    const message = await kit.user("Please reply to me", "k1");
    const args = {
      messageId: message.id,
      decision: "reply",
      reason: "a question",
      evidence: ["reply to me"],
    };
    kit.model.faux.setResponses([
      fauxAssistantMessage(fauxToolCall("route_message", args), { stopReason: "toolUse" }),
      fauxAssistantMessage("routed"),
    ]);

    const conversation = await kit.wake(P1, "route it");

    expect(kit.toolCalls).toHaveLength(1);
    const call = kit.toolCalls[0];
    expect(call?.name).toBe("route_message");
    expect(call?.args).toEqual(args);
    const taskId = call?.binding.taskId ?? "";
    expect(call?.binding).toEqual({
      sessionId: idOf("session", "orchestrator:p1"),
      projectId: P1,
      subject: { kind: "project", id: P1 },
      role: "orchestrator",
      taskId,
    });
    const results = (
      await conversation.entries({ order: "ascending" }, 100, undefined, ctx)
    ).items.filter((e) => ToolResultEntry.is(e));
    expect(results).toHaveLength(1);
    expect(String(results[0]?.byTaskId)).toBe(taskId);

    expect(kit.audit.records).toHaveLength(1);
    expect(kit.audit.records[0]).toMatchObject({
      role: "orchestrator",
      projectId: P1,
      tool: "route_message",
      outcome: "ok",
    });
    const routed = await kit.routing.get(P1, message.id);
    expect(routed.ok && routed.value.current.decision).toBe("reply");
  });

  test("parameters are the registry JSON Schema and every tool is replay-safe", async () => {
    kit = await setupRuntime();
    const agent = await (await kit.runtime.conversationFor(P1)).agent(ctx);
    const listed = kit.registry.list("orchestrator");
    expect(agent.tools.map((t) => t.name).toSorted()).toEqual(listed.map((t) => t.name));
    for (const t of listed) {
      const tool = agent.tools.find((x) => x.name === t.name);
      expect(tool?.parameters).toEqual(t.inputSchema);
      expect(tool?.description).toBe(t.description);
      expect(tool?.replay).toBe("safe");
    }
  });

  test("a refused call is an error result with the dispatcher's text", async () => {
    kit = await setupRuntime();
    const args = { messageId: "msg-404", decision: "reply", reason: "r", evidence: ["x"] };
    kit.model.faux.setResponses([
      fauxAssistantMessage(fauxToolCall("route_message", args), { stopReason: "toolUse" }),
      fauxAssistantMessage("done"),
    ]);
    const conversation = await kit.wake(P1, "route it");
    const result = (
      await conversation.entries({ order: "ascending" }, 100, undefined, ctx)
    ).items.find((e) => ToolResultEntry.is(e));
    const message = result?.model?.[0];
    expect(message?.role === "toolResult" && message.isError).toBe(true);
    expect(JSON.stringify(message)).toContain("failed: message-not-found");
    expect(kit.audit.records.map((r) => r.outcome)).toEqual(["failed"]);
  });

  test("arguments outside the schema are refused by the harness before the dispatcher", async () => {
    kit = await setupRuntime();
    kit.model.faux.setResponses([
      fauxAssistantMessage(fauxToolCall("route_message", { messageId: "m" }), {
        stopReason: "toolUse",
      }),
      fauxAssistantMessage("done"),
    ]);
    await kit.wake(P1, "route it");
    expect(kit.toolCalls).toEqual([]);
    expect(kit.audit.records).toEqual([]);
  });
});
