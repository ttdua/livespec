import { BACKGROUND_CONTEXT } from "@earendil-works/chord/context";
import type { Conversation, ConversationId, Extension, Harness } from "@earendil-works/pi-durable";
import type { ProjectId } from "@livespec/contracts";
import type { ChatStore } from "../ports.ts";
import { ProjectDoc } from "./project-doc.ts";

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

/** Runs `fn` after every earlier call for the same key has settled. */
function serialByKey() {
  const tails = new Map<string, Promise<unknown>>();
  return <T>(key: string, fn: () => Promise<T>): Promise<T> => {
    const run = (tails.get(key) ?? Promise.resolve()).then(fn, fn);
    const tail = run.catch(() => undefined);
    tails.set(key, tail);
    void tail.finally(() => {
      if (tails.get(key) === tail) tails.delete(key);
    });
    return run;
  };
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

  async function create(projectId: ProjectId): Promise<Conversation> {
    const created = await harness.createConversation(
      {
        ownership: { kind: "ownerless" },
        agent: { extensions: [extension], tools: extension.tools ?? [] },
        init: async (tx, id) => {
          (await tx.doc(ProjectDoc, id)).projectId = projectId;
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
