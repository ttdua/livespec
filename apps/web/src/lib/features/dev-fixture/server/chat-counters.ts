import type { ChatService } from "#lib/features/chat/server/chat.service.ts";
import type { ChatVersionCounters } from "#lib/features/chat/server/chat-version.ts";
import type { ReferenceSearch } from "@livespec/references/server";

export type ChatCalls = {
  /** `ChatService.messages` calls. */
  listMessages: number;
  /** `ReferenceSearch.resolveMany` calls only (not `resolveText(s)`). */
  resolveMany: number;
  /** `ChatService.related` calls. */
  related: number;
  /** Version values served to `watch` streams (one per yield); stops growing when no stream is open. */
  versions: number;
};

/** Dev-only counters of the chat reads, installed through the `decorate*` seams. */
export interface ChatCounter {
  readonly decorateChatService: (service: ChatService) => ChatService;
  readonly decorateChatVersions: (counters: ChatVersionCounters) => ChatVersionCounters;
  readonly decorateReferenceSearch: (search: ReferenceSearch) => ReferenceSearch;
  calls(): ChatCalls;
  reset(): void;
}

export function chatCounters(): ChatCounter {
  const counts: ChatCalls = { listMessages: 0, resolveMany: 0, related: 0, versions: 0 };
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
    decorateChatVersions: (counters) => ({
      ...counters,
      async *watch(projectId, abort) {
        for await (const versions of counters.watch(projectId, abort)) {
          counts.versions += 1;
          yield versions;
        }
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
      counts.versions = 0;
    },
  };
}
