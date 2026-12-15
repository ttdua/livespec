import type { RequestsService } from "@livespec/requests";
import type { AttentionSource } from "#lib/features/shell/server/attention.ts";
import type { WaitingRequests } from "./ports.ts";

export function waitingRequestsOf(requests: Pick<RequestsService, "listWaiting">): WaitingRequests {
  return {
    list: async (projectId) =>
      (await requests.listWaiting(projectId)).map(({ id, round, ask, whyNow }) => ({
        id,
        round,
        ask,
        whyNow,
      })),
  };
}

export function waitingAttention(waiting: WaitingRequests): AttentionSource {
  return { waitingCount: async (projectId) => (await waiting.list(projectId)).length };
}
