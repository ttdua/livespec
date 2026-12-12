import type { ChangeId, DomainEvent, EventOf, EventPayloads, ProjectId } from "@livespec/contracts";
import { publishAfterCommit } from "@livespec/contracts/app";
import type { SpecLock } from "../domain/records.ts";
import type { DocsTx } from "../ports.ts";
import { applyOnMerge } from "./apply.ts";
import type { DurableDocsDeps } from "./durable-docs.ts";

export async function changeLocks(
  tx: DocsTx,
  p: ProjectId,
  c: ChangeId,
): Promise<readonly SpecLock[]> {
  return (await tx.locks(p)).filter((l) => l.changeId === c);
}

export function domainEvent<T extends "doc.delta-changed" | "doc.locks-changed">(
  d: DurableDocsDeps,
  projectId: ProjectId,
  type: T,
  payload: EventPayloads[T],
): EventOf<T> {
  return { id: d.ids.next("event"), type, occurredAt: d.clock.now(), projectId, payload };
}

export function locksEvents(
  d: DurableDocsDeps,
  p: ProjectId,
  changeId: ChangeId,
  changed: boolean,
): readonly DomainEvent[] {
  return changed ? [domainEvent(d, p, "doc.locks-changed", { changeId })] : [];
}

/** Applies a change's delta, then publishes its version and lock events after commit. */
export async function applyAndRelease(d: DurableDocsDeps, p: ProjectId, c: ChangeId) {
  const { result, released } = await d.repo.transaction(async (tx) => {
    const held = await changeLocks(tx, p, c);
    return { result: await applyOnMerge(d, tx, p, c), released: held.length > 0 };
  });
  if (result.ok) {
    const events = [...result.value.events, ...locksEvents(d, p, c, released)];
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
  const { ops, released } = await d.repo.transaction(async (tx) => {
    const own = await tx.ops(c);
    const held = await changeLocks(tx, p, c);
    await tx.clearChange(c);
    return { ops: own, released: held.length > 0 };
  });
  const itemIds = ops.map((o) => o.itemId);
  await publishAfterCommit(
    d.bus,
    [
      domainEvent(d, p, "doc.delta-changed", { changeId: c, itemIds }),
      ...locksEvents(d, p, c, released),
    ],
    d.logger,
  );
}
