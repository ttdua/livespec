import {
  domainError,
  err,
  ok,
  type DomainError,
  type EventId,
  type Result,
} from "@livespec/contracts";
import { changedPaths } from "./diff.ts";
import type { HistoryEntry, Versioned } from "./values.ts";

/** Values, not generators: the domain stays pure. A decision emits at most one event. */
export type DecideContext = Readonly<{ now: Date; eventId: EventId }>;

export type SettingsChange<T> =
  | { kind: "unchanged" }
  | { kind: "changed"; next: Versioned<T>; history: HistoryEntry<T> };

/** Optimistic-concurrency check first, then diff `merged` against the current value. */
export function decideChange<T extends object>(
  current: Versioned<T>,
  expectedVersion: number,
  merged: T,
  now: Date,
): Result<SettingsChange<T>, DomainError<"settings-conflict">> {
  if (expectedVersion !== current.version) {
    return err(
      domainError("settings-conflict", "settings changed since they were read", {
        expectedVersion,
        currentVersion: current.version,
      }),
    );
  }
  const changed = changedPaths(current.value, merged);
  if (changed.length === 0) return ok({ kind: "unchanged" });
  const version = current.version + 1;
  return ok({
    kind: "changed",
    next: { version, value: merged },
    history: { version, settings: merged, changed, changedAt: now },
  });
}
