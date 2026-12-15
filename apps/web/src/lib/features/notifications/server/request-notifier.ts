import type { Logger, ProjectId } from "@livespec/contracts";
import { notificationLink } from "../domain/link.ts";
import { newlyWaiting, waitingKey } from "../domain/newly-waiting.ts";
import type { BrowserFeeds } from "./browser-feeds.ts";
import type { DesktopNotifier, WaitingRequest, WaitingRequests } from "./ports.ts";

export type RequestNotifierDeps = Readonly<{
  waiting: WaitingRequests;
  feeds: BrowserFeeds;
  notifier: DesktopNotifier;
  origin: { get(): string | undefined };
  logger: Logger;
}>;

export interface RequestNotifier {
  /** Enqueues the seed read as the project's first link: what waits now never notifies. */
  seed(projectId: ProjectId): Promise<void>;
  /** Diffs the waiting list and notifies each newly waiting request. */
  notifyNew(projectId: ProjectId, eventId: string, requestId: string): Promise<void>;
  /** Diffs the waiting list without notifying (requests that only leave the list). */
  track(projectId: ProjectId, eventId: string): Promise<void>;
  forget(projectId: ProjectId): void;
}

type ProjectState = {
  seen: ReadonlySet<string>;
  chain: Promise<void>;
  seedFailed: boolean;
  /** Request ids passed to `notifyNew` not yet read after a seed; the re-seed leaves them unseen. */
  pending: Set<string>;
};

export function requestNotifier(deps: RequestNotifierDeps): RequestNotifier {
  const states = new Map<ProjectId, ProjectState>();

  const stateOf = (projectId: ProjectId): ProjectState => {
    const existing = states.get(projectId);
    if (existing !== undefined) return existing;
    const created: ProjectState = {
      seen: new Set(),
      chain: Promise.resolve(),
      seedFailed: false,
      pending: new Set(),
    };
    states.set(projectId, created);
    return created;
  };

  /** One job at a time per project, so back-to-back events each diff against the previous result. */
  const enqueue = (
    projectId: ProjectId,
    eventId: string,
    job: (state: ProjectState) => Promise<void>,
  ): Promise<void> => {
    const state = stateOf(projectId);
    const next = state.chain
      .then(() => job(state))
      .catch((error: unknown) => {
        deps.logger.error("request notification failed", {
          event: eventId,
          projectId,
          error: error instanceof Error ? error.name : "unknown",
        });
      });
    state.chain = next;
    return next;
  };

  const send = (projectId: ProjectId, row: { id: string; ask: string; whyNow: string }): void => {
    const origin = deps.origin.get();
    if (origin === undefined) {
      deps.logger.debug("desktop notification skipped: no origin yet", {
        kind: "request",
        id: row.id,
      });
      return;
    }
    deps.notifier.notify({
      title: row.ask,
      body: row.whyNow,
      url: notificationLink(origin, projectId, { kind: "request", id: row.id }),
      kind: "request",
      id: row.id,
    });
  };

  /** After a failed seed read, re-seed with every current row except the triggering request. */
  const reseed = (state: ProjectState, rows: readonly WaitingRequest[]): void => {
    if (!state.seedFailed) {
      state.pending.clear();
      return;
    }
    state.seedFailed = false;
    state.seen = new Set(rows.filter((r) => !state.pending.has(r.id)).map(waitingKey));
    state.pending.clear();
  };

  const seedRead = async (projectId: ProjectId, state: ProjectState): Promise<void> => {
    try {
      state.seen = newlyWaiting(state.seen, await deps.waiting.list(projectId)).seen;
    } catch {
      state.seedFailed = true;
      deps.logger.warn("desktop notification seed failed", { projectId });
    }
  };

  const diff = async (projectId: ProjectId, state: ProjectState, announce: boolean) => {
    const rows = await deps.waiting.list(projectId);
    reseed(state, rows);
    const { fresh, seen } = newlyWaiting(state.seen, rows);
    state.seen = seen;
    if (!announce || deps.feeds.active(projectId)) return;
    for (const row of fresh) send(projectId, row);
  };

  return {
    seed: (projectId) => enqueue(projectId, "seed", (state) => seedRead(projectId, state)),
    notifyNew: (projectId, eventId, requestId) => {
      const state = stateOf(projectId);
      state.pending.add(requestId);
      return enqueue(projectId, eventId, (st) => diff(projectId, st, true));
    },
    track: (projectId, eventId) =>
      enqueue(projectId, eventId, (state) => diff(projectId, state, false)),
    forget: (projectId) => {
      states.delete(projectId);
    },
  };
}
