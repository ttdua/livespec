import { ok } from "@livespec/contracts";
import type { Resolver } from "@livespec/di";
import type { ChangeMessages } from "@livespec/mcp";
import { CHAT_KEY_PREFIX, chatMessageIdOf } from "@livespec/orchestrator";
import { DISCUSSION_KEY_PREFIX } from "@livespec/requests";
import { ChangesToken, InputQueueToken, OrchestratorToken } from "../tokens.ts";

/** How the keys of the Inputs that carry the user's words start. */
const USER_MESSAGE_KEYS = [CHAT_KEY_PREFIX, DISCUSSION_KEY_PREFIX];

/**
 * The messages of the user and the progress reports of a change's agent, through the input queue,
 * the orchestrator and the changes service; each resolves at the call.
 */
export function changeMessagesOf(r: Resolver): ChangeMessages {
  return {
    acknowledge: async (by, line) => {
      const acked = await r
        .resolve(InputQueueToken)
        .acknowledgeNext(by.sessionId, line, { keyPrefixes: USER_MESSAGE_KEYS });
      if (!acked.ok) return acked;
      const { id, idempotencyKey } = acked.value;
      const messageId = chatMessageIdOf(idempotencyKey, by.projectId, by.changeId);
      return ok({ inputId: id, ...(messageId === undefined ? {} : { messageId }) });
    },
    handBack: (by, message, reason) =>
      r.resolve(OrchestratorToken).handBack(by.projectId, message, reason, by.changeId),
    progress: (by, entry) => r.resolve(ChangesToken).recordProgress(by.changeId, entry, "agent"),
  };
}
