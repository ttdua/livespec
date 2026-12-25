import type { ProjectId } from "@livespec/contracts";
import type { WaitingRequest, WaitingRequests } from "#lib/features/notifications/server/ports.ts";

export type FixtureWaiting = {
  /**
   * The seeded rows followed by those of `real`, except the ones whose id a seeded row already
   * has.
   */
  decorate: (real: WaitingRequests) => WaitingRequests;
  add: (projectId: ProjectId, row: WaitingRequest) => void;
  clear: () => void;
};

/** Dev store of waiting requests the journeys seed; rows list oldest first. */
export function createFixtureWaiting(): FixtureWaiting {
  const rows = new Map<string, WaitingRequest[]>();
  const seededOf = (projectId: ProjectId) => rows.get(projectId) ?? [];
  return {
    decorate: (real) => ({
      list: async (projectId) => {
        const stored = await real.list(projectId);
        const seeded = seededOf(projectId);
        const ids = new Set(seeded.map((r) => r.id));
        return [...seeded, ...stored.filter((r) => !ids.has(r.id))];
      },
    }),
    add: (projectId, row) =>
      void rows.set(projectId, [
        ...seededOf(projectId).filter((r) => r.id !== row.id || r.round !== row.round),
        row,
      ]),
    clear: () => rows.clear(),
  };
}
