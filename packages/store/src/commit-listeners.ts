import type { Kysely } from "kysely";
import type { EnqueuedEffect } from "./outbox/enqueue";

/** Notified synchronously after a unit commits with the effects it newly added or rearmed. */
export interface CommitListener {
  onCommit(effects: readonly EnqueuedEffect[]): void;
  /** Receives an error thrown by `onCommit`; must not throw (if it does, the error is dropped). */
  onError(error: unknown): void;
}

// Per database handle, in attach order.
const attached = new WeakMap<object, CommitListener[]>();

/**
 * Attaches `listener` to the handle; returns a function that detaches it. Each call is a separate
 * registration: attaching the same object twice notifies it twice, and a detach removes one
 * registration. Listeners are per Kysely handle: a copy made with `withPlugin` does not notify them.
 */
export function attachCommitListener<DB>(db: Kysely<DB>, listener: CommitListener): () => void {
  const list = attached.get(db) ?? [];
  list.push(listener);
  attached.set(db, list);
  return () => {
    const index = list.indexOf(listener);
    if (index >= 0) list.splice(index, 1);
  };
}

/** Snapshot of the listeners attached to `db`, in attach order. */
export function commitListenersOf<DB>(db: Kysely<DB>): readonly CommitListener[] {
  return [...(attached.get(db) ?? [])];
}

/** Calls every listener; a listener's error goes to its `onError`, never to the caller. */
export function notifyCommit<DB>(db: Kysely<DB>, effects: readonly EnqueuedEffect[]): void {
  for (const listener of commitListenersOf(db)) {
    try {
      listener.onCommit(effects);
    } catch (error) {
      try {
        listener.onError(error);
      } catch {
        // A failing error callback must not fail the committed unit.
      }
    }
  }
}
