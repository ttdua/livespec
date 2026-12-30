import {
  domainError,
  err,
  ok,
  type ChangeId,
  type DocId,
  type DomainError,
  type Result,
} from "@livespec/contracts";
import { lockHolder, locksFor, type WantedLock } from "../domain/locks.ts";
import type { SpecConcurrency, SpecLock } from "../domain/records.ts";
import type { DocsTx } from "../ports.ts";
import type { ApplyDeps } from "./apply.ts";
import { cascade, type Cascade } from "./cascade.ts";
import { checkWrite, type WriteContext } from "./checks.ts";
import type { DeltaWrite } from "./durable-docs.ts";
import { mergeOp, type Merged } from "./merge-op.ts";

export type WriteCode = "invalid-op" | "spec-locked";

/** Result of a write and the item it concerns (`null` for an add refused before it got an id). */
export type WriteOutcome = {
  readonly result: Result<{ itemId: DocId }, DomainError<WriteCode>>;
  readonly itemId: DocId | null;
  /** Items put or dropped, deduplicated, the put item first; empty for a refusal. */
  readonly touched: readonly DocId[];
  /** Whether a wanted lock was not yet held by this change; false for a refusal. */
  readonly newLocks: boolean;
};

function touchedBy(effects: Cascade): readonly DocId[] {
  const put = effects.put === undefined ? [] : [effects.put.itemId];
  return [...new Set([...put, ...effects.drop])];
}

function hasNewLock(
  held: readonly SpecLock[],
  wanted: readonly WantedLock[],
  changeId: ChangeId,
): boolean {
  return wanted.some(
    (w) => !held.some((h) => h.changeId === changeId && h.key === w.key && h.scope === w.scope),
  );
}

/** Locks a merged write needs; a dropped own addition takes none (its lock is already held). */
function wantedLocks(merged: Merged, ctx: WriteContext): readonly WantedLock[] {
  return "put" in merged ? locksFor(merged.put, ctx.living) : [];
}

function lockRefusal(
  held: readonly SpecLock[],
  wanted: readonly WantedLock[],
  changeId: ChangeId,
  itemId: DocId,
): DomainError<"spec-locked"> | undefined {
  const holder = lockHolder(held, wanted, changeId);
  if (holder === undefined) return undefined;
  const key = wanted[0]?.key;
  return domainError("spec-locked", `spec item locked by ${holder}`, { holder, itemId, key });
}

async function store(tx: DocsTx, w: DeltaWrite, effects: Cascade, locks: readonly WantedLock[]) {
  for (const itemId of effects.drop) await tx.deleteOp(w.changeId, itemId);
  if (effects.put !== undefined) await tx.putOp(effects.put);
  // `addLock` is a no-op when this change already holds the row.
  for (const l of locks) await tx.addLock({ ...l, changeId: w.changeId });
}

function refuse(itemId: DocId | null, error: DomainError<WriteCode>): WriteOutcome {
  return { result: err(error), itemId, touched: [], newLocks: false };
}

/**
 * One delta write inside `tx`: every check and the lock check run before the
 * first write, because a refusal is returned as a value and the transaction commits.
 */
export async function writeDelta(
  d: ApplyDeps,
  tx: DocsTx,
  w: DeltaWrite,
  mode: SpecConcurrency,
): Promise<WriteOutcome> {
  const ctx: WriteContext = { living: await tx.living(w.projectId), ops: await tx.ops(w.changeId) };
  const checked = checkWrite(w, ctx);
  if (!checked.ok) return refuse("itemId" in w ? w.itemId : null, checked.error);
  const itemId = checked.value.itemId ?? d.ids.next("doc");
  const merged = mergeOp(
    checked.value,
    { projectId: w.projectId, changeId: w.changeId, itemId },
    ctx,
  );
  const locks = mode === "lock" ? wantedLocks(merged, ctx) : [];
  const held = await tx.locks(w.projectId);
  const locked = lockRefusal(held, locks, w.changeId, itemId);
  if (locked !== undefined) return refuse(itemId, locked);
  const effects = cascade(merged, ctx);
  await store(tx, w, effects, locks);
  await tx.bumpRevision(w.changeId, d.clock.now());
  const newLocks = hasNewLock(held, locks, w.changeId);
  return { result: ok({ itemId }), itemId, touched: touchedBy(effects), newLocks };
}
