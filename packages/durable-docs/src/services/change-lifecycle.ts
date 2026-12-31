import type { ChangeId, DomainEvent, EventOf, EventPayloads, ProjectId } from "@livespec/contracts";
import { publishAfterCommit } from "@livespec/contracts/app";
import type { SpecLock } from "../domain/records.ts";
import type { DocsTx } from "../ports.ts";
import { applyOnMerge, clearDelta, type ApplyDeps } from "./apply.ts";
import type { DurableDocsDeps } from "./durable-docs.ts";
import type { WriteOutcome } from "./write-delta.ts";

export async function changeLocks(
  tx: DocsTx,
  p: ProjectId,
  c: ChangeId,
): Promise<readonly SpecLock[]> {
  return (await tx.locks(p)).filter((l) => l.changeId === c);
}

function domainEvent<T extends "doc.delta-changed" | "doc.locks-changed">(
  d: ApplyDeps,
  projectId: ProjectId,
  type: T,
  payload: EventPayloads[T],
): EventOf<T> {
  return { id: d.ids.next("event"), type, occurredAt: d.clock.now(), projectId, payload };
}

function locksEvents(
  d: ApplyDeps,
  p: ProjectId,
  changeId: ChangeId,
  changed: boolean,
): readonly DomainEvent[] {
  return changed ? [domainEvent(d, p, "doc.locks-changed", { changeId })] : [];
}

/** Events of an accepted write: its touched items and, when it took a lock, the lock change. */
export function deltaEvents(
  d: ApplyDeps,
  p: ProjectId,
  changeId: ChangeId,
  outcome: WriteOutcome,
): readonly DomainEvent[] {
  return [
    domainEvent(d, p, "doc.delta-changed", { changeId, itemIds: outcome.touched }),
    ...locksEvents(d, p, changeId, outcome.newLocks),
  ];
}

/**
 * Applies a change's delta inside `tx`, which records the version events. `released` are the lock
 * events, not recorded. A refusal has written nothing and has no events.
 */
export async function applyInTx(d: ApplyDeps, tx: DocsTx, p: ProjectId, c: ChangeId) {
  const held = await changeLocks(tx, p, c);
  const result = await applyOnMerge(d, tx, p, c);
  return { result, released: locksEvents(d, p, c, result.ok && held.length > 0) };
}

/** Clears a change's delta and locks inside `tx`; returns the events, which are not recorded. */
export async function discardInTx(
  d: ApplyDeps,
  tx: DocsTx,
  p: ProjectId,
  c: ChangeId,
): Promise<readonly DomainEvent[]> {
  const ops = await tx.ops(c);
  const itemIds = ops.map((o) => o.itemId);
  const held = await changeLocks(tx, p, c);
  await clearDelta(tx, c, ops, d.clock.now());
  return [
    domainEvent(d, p, "doc.delta-changed", { changeId: c, itemIds }),
    ...locksEvents(d, p, c, held.length > 0),
  ];
}

/** Applies a change's delta, then publishes its version and lock events after commit. */
export async function applyAndRelease(d: DurableDocsDeps, p: ProjectId, c: ChangeId) {
  const { result, released } = await d.repo.transaction((tx) => applyInTx(d, tx, p, c));
  if (result.ok) {
    await publishAfterCommit(d.bus, [...result.value.events, ...released], d.logger);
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
