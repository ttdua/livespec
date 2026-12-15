import type { EventBus, ProjectId } from "@livespec/contracts";
import { liveValue } from "#lib/server/live/live-value.ts";
import { watchEvents } from "#lib/server/live/watch-events.ts";
import type { AttentionSource } from "./attention.ts";

/** Yields the waiting count now and whenever a request event of the project changes it. */
export function waitingCounts(
  attention: AttentionSource,
  bus: EventBus,
  projectId: ProjectId,
  abort: AbortSignal,
): AsyncGenerator<number> {
  return liveValue(
    () => attention.waitingCount(projectId),
    watchEvents(
      bus,
      [
        "request.opened",
        "request.revised",
        "request.changes-requested",
        "request.answered",
        "request.withdrawn",
      ],
      (e) => e.projectId === projectId,
    ),
    abort,
  );
}
