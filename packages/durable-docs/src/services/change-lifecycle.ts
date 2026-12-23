import type { ChangeId, DomainEvent, EventOf, EventPayloads, ProjectId } from "@livespec/contracts";
import { publishAfterCommit } from "@livespec/contracts/app";
import type { SpecLock } from "../domain/records.ts";
import type { DocsTx } from "../ports.ts";
import { applyOnMerge, type ApplyDeps } from "./apply.ts";
import type { DurableDocsDeps } from "./durable-docs.ts";

export async function changeLocks(
  tx: DocsTx,
  p: ProjectId,
  c: ChangeId,
): Promise<readonly SpecLock[]> {
  return (await tx.locks(p)).filter((l) => l.changeId === c);
}

export function domainEvent<T extends "doc.delta-changed" | "doc.locks-changed">(
  d: ApplyDeps,
  projectId: ProjectId,
  type: T,
  payload: EventPayloads[T],
): EventOf<T> {
  return { id: d.ids.next("event"), type, occurredAt: d.clock.now(), projectId, payload };
}

export function locksEvents(
  d: ApplyDeps,
  p: ProjectId,
  changeId: ChangeId,
  changed: boolean,
): readonly DomainEvent[] {
  return changed ? [domainEvent(d, p, "doc.locks-changed", { changeId })] : [];
}

/**
 * Applies a change's delta inside `tx` and records the events on it, which are returned to be
 * published after commit. A refusal has written nothing and has no events.
 */
export async function applyInTx(d: ApplyDeps, tx: DocsTx, p: ProjectId, c: ChangeId) {
  const held = await changeLocks(tx, p, c);
  const result = await applyOnMerge(d, tx, p, c);
  if (!result.ok) return { result, events: [] };
  const released = locksEvents(d, p, c, held.length > 0);
  for (const event of released) tx.recordEvent(event);
  return { result, events: [...result.value.events, ...released] };
}

/**
 * Clears a change's delta and locks inside `tx` and records the events on it, which are returned to
 * be published after commit.
 */
export async function discardInTx(
  d: ApplyDeps,
  tx: DocsTx,
  p: ProjectId,
  c: ChangeId,
): Promise<readonly DomainEvent[]> {
  const itemIds = (await tx.ops(c)).map((o) => o.itemId);
  const held = await changeLocks(tx, p, c);
  await tx.clearChange(c);
  const events = [
    domainEvent(d, p, "doc.delta-changed", { changeId: c, itemIds }),
    ...locksEvents(d, p, c, held.length > 0),
  ];
  for (const event of events) tx.recordEvent(event);
  return events;
}

/** Applies a change's delta, then publishes its version and lock events after commit. */
export async function applyAndRelease(d: DurableDocsDeps, p: ProjectId, c: ChangeId) {
  const { result, events } = await d.repo.transaction((tx) => applyInTx(d, tx, p, c));
  if (result.ok) {
    await publishAfterCommit(d.bus, events, d.logger);
    const versions = result.value.versions.length;
    d.logger.info("delta applied", { projectId: p, changeId: c, versions });
  } else {
    const code = result.error.code;
    d.logger.info("delta apply refused", { projectId: p, changeId: c, code });
  }
  return result;
}

/** Clears a change's delta and locks, then publishes the touched items and lock release. */
export async function discardChange(d: DurableDocsDeps, p: ProjectId, c: ChangeId) {
  const events = await d.repo.transaction((tx) => discardInTx(d, tx, p, c));
  await publishAfterCommit(d.bus, events, d.logger);
}
