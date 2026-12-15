import type { EventBus, ProjectId } from "@livespec/contracts";
import { BOARD_EVENTS } from "./board-tokens.ts";

export type BoardStamps = {
  /** How many board events of the project were seen since the app started. */
  stamp(projectId: ProjectId): number;
  dispose(): void;
};

/**
 * One counter per project, bumped by every board event. `getBoard` and the live token both read it,
 * so they compare like with like. Create it before any stream subscribes: bus delivery follows
 * subscription order, so a stream re-reading after an event then sees the bumped stamp.
 */
export function createBoardStamps(bus: EventBus): BoardStamps {
  const counts = new Map<ProjectId, number>();
  const offs = BOARD_EVENTS.map((type) =>
    bus.subscribe(type, (e) => {
      counts.set(e.projectId, (counts.get(e.projectId) ?? 0) + 1);
    }),
  );
  return {
    stamp: (projectId) => counts.get(projectId) ?? 0,
    dispose() {
      for (const off of offs) off();
    },
  };
}
