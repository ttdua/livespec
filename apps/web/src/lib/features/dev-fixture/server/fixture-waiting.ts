import type { ProjectId } from "@livespec/contracts";
import type { WaitingRequest, WaitingRequests } from "#lib/features/notifications/server/ports.ts";

export type FixtureWaiting = {
  source: WaitingRequests;
  add: (projectId: ProjectId, row: WaitingRequest) => void;
  clear: () => void;
};

/**
 * Dev store of waiting requests the journeys seed; rows list oldest first. With `stored`, the
 * requests it lists follow them, except those whose id a seeded row already has; `clear` empties
 * only the seeded rows.
 */
export function createFixtureWaiting(stored?: () => Promise<WaitingRequests>): FixtureWaiting {
  const rows = new Map<string, WaitingRequest[]>();
  const list = async (projectId: ProjectId): Promise<readonly WaitingRequest[]> => {
    const seeded = rows.get(projectId) ?? [];
    const ids = new Set(seeded.map((r) => r.id));
    const real = stored === undefined ? [] : await (await stored()).list(projectId);
    return [...seeded, ...real.filter((r) => !ids.has(r.id))];
  };
  return {
    source: { list },
    add: (projectId, row) =>
      void rows.set(projectId, [
        ...(rows.get(projectId) ?? []).filter((r) => r.id !== row.id || r.round !== row.round),
        row,
      ]),
    clear: () => rows.clear(),
  };
}
