import { afterEach, describe, expect, test } from "bun:test";
import { P1, setupOrchestrator, type OrchestratorTestbed } from "../testing/testbed.ts";
import { createConversationLink } from "../../src/server/conversation-link.ts";
import { createOrchestratorService } from "../../src/server/orchestrator-service.ts";

let current: OrchestratorTestbed | undefined;
afterEach(() => current?.dispose());

describe("conversation link", () => {
  test("Before fill a post is stored and nothing is submitted; start() submits it once", async () => {
    const s = (current = await setupOrchestrator());
    const link = createConversationLink();
    const service = createOrchestratorService({ ...s.deps, conversation: link });
    const posted = await service.postUserMessage({ projectId: P1, text: "hi", key: "k1" });
    expect(posted.ok).toBe(true);
    const notice = { eventId: "e1", type: "change.merged", ids: {} };
    await link.relay(P1, { requestId: "relay:e1", text: "text", notice });
    await link.notice(P1, notice);
    expect(await s.chat.page(P1, { limit: 5 })).toHaveLength(1);
    expect(s.conversation.submissions).toEqual([]);

    link.fill(s.conversation);
    await service.start();
    await service.start();
    expect(s.conversation.submissions).toEqual([{ projectId: P1, messageId: "msg-1", attempt: 1 }]);
  });
});
