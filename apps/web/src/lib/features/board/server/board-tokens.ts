import { EVENT_TYPES, type EventBus, type EventType, type ProjectId } from "@livespec/contracts";
import { liveValue } from "#lib/server/live/live-value.ts";
import { watchEvents } from "#lib/server/live/watch-events.ts";
import type { BoardService } from "./board.service.ts";

const EXTRA: readonly EventType[] = [
  "session.created",
  "session.ended",
  "pull-request.checks-changed",
  "verify.finished",
  "unit.attempt-finished",
  // Does not say whether issue links changed; the board read has a fixed cost.
  "message.routed",
];

/** Events that can change what the board shows. */
export const BOARD_EVENTS: readonly EventType[] = [
  ...EVENT_TYPES.filter((t) => /^(change|shaping|request)\./.test(t)),
  ...EXTRA,
];

/** The board's event stamp as a string; it yields only when the stamp changed. */
export async function* boardTokens(
  service: Pick<BoardService, "version">,
  bus: EventBus,
  projectId: ProjectId,
  abort: AbortSignal,
): AsyncGenerator<string> {
  yield* liveValue(
    () => service.version(projectId),
    watchEvents(bus, BOARD_EVENTS, (e) => e.projectId === projectId),
    abort,
  );
}
