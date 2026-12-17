import type { ChatService } from "#lib/features/chat/server/chat.service.ts";
import type { ReferenceSearch } from "@livespec/references/server";

export type ChatCalls = {
  listMessages: number;
  resolveMany: number;
  related: number;
};

/** Dev-only counters of the chat reads, installed through the `decorate*` seams. */
export interface ChatCounter {
  readonly decorateChatService: (service: ChatService) => ChatService;
  readonly decorateReferenceSearch: (search: ReferenceSearch) => ReferenceSearch;
  calls(): ChatCalls;
  reset(): void;
}

export function chatCounters(): ChatCounter {
  const counts: ChatCalls = { listMessages: 0, resolveMany: 0, related: 0 };
  return {
    decorateChatService: (service) => ({
      ...service,
      messages: (projectId, cursor) => {
        counts.listMessages += 1;
        return service.messages(projectId, cursor);
      },
      related: (projectId) => {
        counts.related += 1;
        return service.related(projectId);
      },
    }),
    decorateReferenceSearch: (search) => ({
      ...search,
      resolveMany: (projectId, refs) => {
        counts.resolveMany += 1;
        return search.resolveMany(projectId, refs);
      },
    }),
    calls: () => ({ ...counts }),
    reset() {
      counts.listMessages = 0;
      counts.resolveMany = 0;
      counts.related = 0;
    },
  };
}
