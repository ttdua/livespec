import type { ProjectId } from "@livespec/contracts";
import type { WaitingRequest, WaitingRequests } from "#lib/features/notifications/server/ports.ts";

export type FixtureWaiting = {
  source: WaitingRequests;
  add: (projectId: ProjectId, row: WaitingRequest) => void;
  clear: () => void;
};

/** Dev store of waiting requests the journeys seed; rows list oldest first. */
export function createFixtureWaiting(): FixtureWaiting {
  const rows = new Map<string, WaitingRequest[]>();
  return {
    source: { list: async (projectId) => [...(rows.get(projectId) ?? [])] },
    add: (projectId, row) =>
      void rows.set(projectId, [
        ...(rows.get(projectId) ?? []).filter((r) => r.id !== row.id || r.round !== row.round),
        row,
      ]),
    clear: () => rows.clear(),
  };
}
