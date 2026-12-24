import type { Effort, ModelRef, ProjectId, SessionId, SessionRole } from "@livespec/contracts";
import { publishAfterCommit } from "@livespec/contracts/app";
import type { PoolSessionState, SessionSubject } from "../domain/values.ts";
import type { SessionPoolDeps } from "./deps.ts";

type EventDeps = Pick<SessionPoolDeps, "bus" | "ids" | "clock" | "logger" | "timers">;
type Target = { readonly id: SessionId; readonly projectId: ProjectId };

export const ACTIVITY_INTERVAL_MS = 250;

export type SessionEvents = {
  /**
   * Published after the state was stored, and with an unchanged state after the effort changed or
   * a wait ended: readers show those beside it. Mostly published on the session's chain, so a
   * handler must not wait for that chain.
   */
  stateChanged(
    s: Target & { readonly subject: SessionSubject },
    state: PoolSessionState,
  ): Promise<void>;
  created(s: Target, p: { role: SessionRole; model: ModelRef; effort: Effort }): Promise<void>;
  ended(s: Target, reason: "closed" | "exited" | "failed"): Promise<void>;
};

export function createSessionEvents(deps: EventDeps): SessionEvents {
  const base = () => ({ id: deps.ids.next("event"), occurredAt: deps.clock.now() });
  return {
    stateChanged: (s, state) =>
      publishAfterCommit(
        deps.bus,
        [
          {
            ...base(),
            type: "session.state-changed",
            projectId: s.projectId,
            payload: {
              sessionId: s.id,
              state,
              ...(s.subject.kind === "change"
                ? { changeId: s.subject.id }
                : { shapingId: s.subject.id }),
            },
          },
        ],
        deps.logger,
      ),
    created: (s, p) =>
      publishAfterCommit(
        deps.bus,
        [
          {
            ...base(),
            type: "session.created",
            projectId: s.projectId,
            payload: { sessionId: s.id, ...p },
          },
        ],
        deps.logger,
      ),
    ended: (s, reason) =>
      publishAfterCommit(
        deps.bus,
        [
          {
            ...base(),
            type: "session.ended",
            projectId: s.projectId,
            payload: { sessionId: s.id, reason },
          },
        ],
        deps.logger,
      ),
  };
}

export type ActivityPublisher = {
  /** Publishes `session.activity` at once, then at most once per 250 ms with the latest version last. */
  notify(s: Target, version: number): void;
  dispose(): void;
};

type Window = { pending: number | undefined; timer: { cancel(): void } };

export function createActivityPublisher(deps: EventDeps): ActivityPublisher {
  const windows = new Map<SessionId, Window>();

  const publish = (s: Target, version: number): void => {
    void publishAfterCommit(
      deps.bus,
      [
        {
          id: deps.ids.next("event"),
          occurredAt: deps.clock.now(),
          type: "session.activity",
          projectId: s.projectId,
          payload: { sessionId: s.id, version },
        },
      ],
      deps.logger,
    );
  };

  const open = (s: Target): void => {
    const timer = deps.timers.after(ACTIVITY_INTERVAL_MS, () => {
      const w = windows.get(s.id);
      if (w === undefined) return;
      if (w.pending === undefined) {
        windows.delete(s.id);
        return;
      }
      const version = w.pending;
      windows.delete(s.id);
      publish(s, version);
      open(s);
    });
    windows.set(s.id, { pending: undefined, timer });
  };

  return {
    notify(s, version) {
      const w = windows.get(s.id);
      if (w !== undefined) {
        w.pending = version;
        return;
      }
      publish(s, version);
      open(s);
    },
    dispose() {
      for (const w of windows.values()) w.timer.cancel();
      windows.clear();
    },
  };
}
