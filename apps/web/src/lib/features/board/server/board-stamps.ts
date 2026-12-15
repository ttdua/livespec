import type { EventBus, ProjectId } from "@livespec/contracts";
import { BOARD_EVENTS } from "./board-tokens.ts";

export type BoardStamps = {
  /** `<epoch>.<count>`: the count of board events of the project since this instance started. */
  stamp(projectId: ProjectId): string;
  dispose(): void;
};

/**
 * One counter per project, bumped by every board event. `getBoard` and the live token both read it,
 * so they compare like with like. Create it before any stream subscribes: bus delivery follows
 * subscription order, so a stream re-reading after an event then sees the bumped stamp. The
 * epoch (one per process) keeps a restarted counter from colliding with a stamp a client holds.
 */
export function createBoardStamps(bus: EventBus, epoch: string): BoardStamps {
  const counts = new Map<ProjectId, number>();
  const offs = BOARD_EVENTS.map((type) =>
    bus.subscribe(type, (e) => {
      counts.set(e.projectId, (counts.get(e.projectId) ?? 0) + 1);
    }),
  );
  return {
    stamp: (projectId) => `${epoch}.${counts.get(projectId) ?? 0}`,
    dispose() {
      for (const off of offs) off();
    },
  };
}
