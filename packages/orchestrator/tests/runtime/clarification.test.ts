import { afterEach, expect, test } from "bun:test";
import { BACKGROUND_CONTEXT as ctx } from "@earendil-works/chord/context";
import { fauxAssistantMessage, fauxToolCall } from "@earendil-works/pi-ai/providers/faux";
import { P1 } from "../testing/testbed.ts";
import { setupRuntime, type RuntimeKit } from "../testing/runtime-kit.ts";

let kit: RuntimeKit | undefined;
afterEach(async () => {
  await kit?.dispose();
  kit = undefined;
});

test("Two picks of just answer at once wake the conversation once", async () => {
  kit = await setupRuntime();
  kit.unlink();
  const message = await kit.post("hello there", "k1");
  await kit.chat.markSubmitted(P1, message.id, 1);
  const asked = await kit.linked.askClarification(P1, {
    messageId: message.id,
    question: "Where should this go?",
    choices: [{ decision: "shape", title: "Greeting" }, { decision: "reply" }],
  });
  if (!asked.ok) throw new Error(asked.error.code);
  kit.link.fill(kit.runtime);
  const route = {
    messageId: message.id,
    decision: "reply",
    reason: "a greeting",
    evidence: ["hello"],
  };
  kit.model.faux.setResponses([
    fauxAssistantMessage(fauxToolCall("route_message", route), { stopReason: "toolUse" }),
    fauxAssistantMessage("hello"),
  ]);
  const pick = () => kit?.linked.answerQuestion(P1, asked.value.id, 1);
  const picks = await Promise.all([pick(), pick()]);
  expect(picks.map((p) => p?.ok)).toEqual([true, true]);
  await (await kit.runtime.conversationFor(P1)).waitForIdle(ctx);
  await kit.runtime.settled();
  expect(kit.model.faux.state.callCount).toBe(2);
  const record = await kit.routing.get(P1, message.id);
  expect(record.ok && record.value.redirects.map((r) => r.decision)).toEqual(["reply", "reply"]);
});
