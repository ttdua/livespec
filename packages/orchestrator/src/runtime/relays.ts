import { BACKGROUND_CONTEXT } from "@earendil-works/chord/context";
import { defineEntry, type Conversation } from "@earendil-works/pi-durable";
import type { Clock, Logger } from "@livespec/contracts";
import { noticeText, type NoticeFacts } from "../domain/texts.ts";
import type { ConversationPort } from "../server/ports.ts";
import type { Wake } from "./wake.ts";

export const NOTICE_ENTRY = "livespec.notice";

/** An event the model sees at its next run; writing it never starts a run. */
export const NoticeEntry = defineEntry<{
  eventId: string;
  type: string;
  ids: Record<string, string>;
}>(NOTICE_ENTRY);

export type RelaysDeps = Readonly<{
  wake: Pick<Wake, "wakeWith" | "withConversation">;
  clock: Clock;
  logger: Logger;
}>;

export type Relays = Pick<ConversationPort, "relay" | "notice">;

/**
 * Writes `notice` under `requestId`. A repeated request id adds nothing, so a relay written as a
 * notice while the model was unavailable never wakes the conversation when it is delivered again.
 */
async function writeNotice(
  conversation: Conversation,
  requestId: string,
  notice: NoticeFacts,
  clock: Clock,
): Promise<void> {
  const text = noticeText(notice.type, notice.ids);
  await conversation.submit(
    {
      type: "write",
      requestId,
      entry: {
        kind: NOTICE_ENTRY,
        data: { eventId: notice.eventId, type: notice.type, ids: { ...notice.ids } },
        model: [{ role: "user", content: text, timestamp: clock.now().getTime() }],
      },
    },
    BACKGROUND_CONTEXT,
  );
}

/**
 * Relays wake the conversation through the wake (same per-project lock and model check as user
 * messages); while the model is unavailable they are written as notices. Notices are writes.
 */
export function createRelays(deps: RelaysDeps): Relays {
  const { wake, clock, logger } = deps;
  return {
    relay: (projectId, relay) =>
      wake.wakeWith(projectId, {
        submit: async (conversation) => {
          await conversation.submit(
            {
              type: "input",
              content: relay.text,
              requestId: relay.requestId,
              whenBusy: "followUp",
            },
            BACKGROUND_CONTEXT,
          );
          logger.info("orchestrator relay submitted", { projectId, requestId: relay.requestId });
        },
        instead: async (conversation) => {
          await writeNotice(conversation, relay.requestId, relay.notice, clock);
          logger.info("orchestrator relay noted", { projectId, requestId: relay.requestId });
        },
      }),
    notice: (projectId, notice) =>
      wake.withConversation(projectId, (conversation) =>
        writeNotice(conversation, `notice:${notice.eventId}`, notice, clock),
      ),
  };
}
