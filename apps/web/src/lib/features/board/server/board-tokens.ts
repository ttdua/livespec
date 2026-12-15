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
];

/** Events that can change what the board shows. */
export const BOARD_EVENTS: readonly EventType[] = [
  ...EVENT_TYPES.filter((t) => /^(change|shaping|request)\./.test(t)),
  ...EXTRA,
];

/** `"<version>#<tick>"`: the tick makes every signal a new token, even at an equal version. */
export async function* boardTokens(
  service: Pick<BoardService, "version">,
  bus: EventBus,
  projectId: ProjectId,
  abort: AbortSignal,
): AsyncGenerator<string> {
  let tick = 0;
  const stream = liveValue(
    async () => `${await service.version(projectId)}#${tick++}`,
    watchEvents(bus, BOARD_EVENTS, (e) => e.projectId === projectId),
    abort,
    () => false,
  );
  yield* stream;
}
