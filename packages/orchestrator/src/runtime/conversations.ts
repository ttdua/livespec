import { BACKGROUND_CONTEXT } from "@earendil-works/chord/context";
import type { Conversation, ConversationId, Extension, Harness } from "@earendil-works/pi-durable";
import type { ProjectId } from "@livespec/contracts";
import type { ChatStore } from "../ports.ts";
import { ProjectDoc } from "./project-doc.ts";
import { serialByKey } from "../server/serial.ts";

export type Conversations = Readonly<{
  /** The project's conversation, created on first use; concurrent first uses create one. */
  conversationFor(projectId: ProjectId): Promise<Conversation>;
}>;

/** pi-durable ids are integers; the mapping table stores their decimal text. */
const isConversationId = (n: number): n is ConversationId => Number.isSafeInteger(n) && n > 0;

function parseConversationId(stored: string): ConversationId {
  const n = Number(stored);
  if (!isConversationId(n)) throw new Error(`stored conversation id is not an id: ${stored}`);
  return n;
}

/**
 * One ownerless conversation per project, its id kept in `orchestrator_conversations`. A new
 * conversation selects exactly the livespec extension and its tools, and records its project.
 */
export function createConversations(deps: {
  harness: Harness;
  chat: ChatStore;
  extension: Extension;
}): Conversations {
  const { harness, chat, extension } = deps;
  const serial = serialByKey();
  const ctx = BACKGROUND_CONTEXT;

  async function open(stored: string): Promise<Conversation> {
    const conversation = await harness.conversation(parseConversationId(stored), ctx);
    if (conversation === undefined) throw new Error(`conversation ${stored} is missing`);
    return conversation;
  }

  /**
   * Two processes creating the first conversation of a project at once each create one: the first
   * `saveConversation` wins and the loser's conversation stays in the pi file, ownerless and
   * unreferenced (it holds no messages and is never woken). `serial` only orders one process.
   */
  async function create(projectId: ProjectId): Promise<Conversation> {
    const created = await harness.createConversation(
      {
        ownership: { kind: "ownerless" },
        agent: { extensions: [extension], tools: extension.tools ?? [] },
        init: async (tx, id) => {
          const doc = await tx.doc(ProjectDoc, id);
          doc.projectId = projectId;
          doc.epoch = crypto.randomUUID();
        },
      },
      ctx,
    );
    const stored = await chat.saveConversation(projectId, String(created.id));
    return stored === String(created.id) ? created : open(stored);
  }

  return {
    conversationFor: (projectId) =>
      serial(projectId, async () => {
        const known = await chat.conversationOf(projectId);
        return known === undefined ? create(projectId) : open(known.conversationId);
      }),
  };
}
