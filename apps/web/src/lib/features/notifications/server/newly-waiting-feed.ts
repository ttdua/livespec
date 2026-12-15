import type { EventBus, ProjectId } from "@livespec/contracts";
import { signalStream } from "#lib/server/live/signal-stream.ts";
import { watchEvents } from "#lib/server/live/watch-events.ts";
import { newlyWaiting, waitingKey } from "../domain/newly-waiting.ts";
import type { BrowserFeeds } from "./browser-feeds.ts";
import type { WaitingRequest, WaitingRequests } from "./ports.ts";

const REQUEST_EVENTS = [
  "request.opened",
  "request.revised",
  "request.changes-requested",
  "request.answered",
  "request.withdrawn",
] as const;

const keyOf = (rows: readonly WaitingRequest[]): string => rows.map(waitingKey).join(",");

/**
 * Yields `[]`, then on each request event of the project the cumulative list of rows waiting now
 * and absent from the baseline taken at start, whenever that list changes. Counts as an open feed
 * for `feeds` until aborted or closed.
 */
export async function* newlyWaitingStream(
  deps: { waiting: WaitingRequests; bus: EventBus; feeds: BrowserFeeds },
  projectId: ProjectId,
  abort: AbortSignal,
  leaseId?: string,
): AsyncGenerator<readonly WaitingRequest[]> {
  const release = abort.aborted ? () => {} : deps.feeds.add(projectId, leaseId);
  abort.addEventListener("abort", release, { once: true });
  const signals = signalStream(
    watchEvents(deps.bus, REQUEST_EVENTS, (e) => e.projectId === projectId),
    abort,
  );
  try {
    const baseline = new Set((await deps.waiting.list(projectId)).map(waitingKey));
    let last: readonly WaitingRequest[] = [];
    yield last;
    for await (const _ of signals) {
      const { fresh } = newlyWaiting(baseline, await deps.waiting.list(projectId));
      if (keyOf(fresh) === keyOf(last)) continue;
      last = fresh;
      yield fresh;
    }
  } finally {
    abort.removeEventListener("abort", release);
    release();
    await signals.return?.();
  }
}
