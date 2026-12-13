import { errorName } from "../error-name.ts";
import type { ChangeId } from "@livespec/contracts";
import type { PoolCore } from "./context.ts";

/**
 * Keeps the change's priority and paused flag on its session rows, so the slot order needs no
 * lookup into changes, then lets the scheduler pick again. A failed write is logged by code only.
 */
function handler<E extends { readonly payload: { readonly changeId: ChangeId } }>(
  core: PoolCore,
  update: (e: E) => Promise<void>,
): (e: E) => Promise<void> {
  return async (e) => {
    if (core.flags.disposed) return;
    try {
      await update(e);
      // Resolves once a pass that started after the update has finished.
      await core.scheduler.run();
    } catch (error) {
      core.deps.logger.warn("change event not applied", {
        changeId: e.payload.changeId,
        error: errorName(error),
      });
    }
  };
}

/** Subscribes to the change events the slot order depends on; returns the unsubscribe function. */
export function subscribeChangeEvents(core: PoolCore): () => void {
  const { bus, repo } = core.deps;
  const subject = (changeId: ChangeId) => ({ kind: "change", id: changeId }) as const;
  const stops = [
    bus.subscribe(
      "change.priority-changed",
      handler(core, (e) =>
        repo.setSubjectPriority(subject(e.payload.changeId), e.payload.priority),
      ),
    ),
    bus.subscribe(
      "change.paused",
      handler(core, (e) => repo.setSubjectPaused(subject(e.payload.changeId), true)),
    ),
    bus.subscribe(
      "change.resumed",
      handler(core, (e) => repo.setSubjectPaused(subject(e.payload.changeId), false)),
    ),
  ];
  return () => {
    for (const stop of stops) stop();
  };
}
