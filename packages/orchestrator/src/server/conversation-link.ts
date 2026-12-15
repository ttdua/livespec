import type { ConversationLink, ConversationPort } from "./ports.ts";

export function createConversationLink(): ConversationLink {
  let target: ConversationPort | undefined;
  return {
    fill: (port) => {
      target = port;
    },
    submitMessage: async (p, message, attempt, note) =>
      target?.submitMessage(p, message, attempt, note),
    relay: async (p, requestId, text) => target?.relay(p, requestId, text),
    notice: async (p, text) => target?.notice(p, text),
  };
}
