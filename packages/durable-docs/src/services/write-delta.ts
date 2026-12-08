import {
  domainError,
  err,
  ok,
  type Async,
  type ChangeId,
  type DocId,
  type DomainError,
  type IdGenerator,
  type Logger,
  type Result,
} from "@livespec/contracts";
import { lockHolder, locksFor, type WantedLock } from "../domain/locks.ts";
import type { SpecConcurrency, SpecLock } from "../domain/records.ts";
import type { DocsTx } from "../ports.ts";
import { cascade, type Cascade } from "./cascade.ts";
import { checkWrite, type WriteContext } from "./checks.ts";
import type { DeltaWrite } from "./durable-docs.ts";
import { mergeOp, type Merged } from "./merge-op.ts";

type WriteCode = "invalid-op" | "spec-locked";

export type WriteDeps = {
  readonly ids: IdGenerator;
  readonly logger: Logger;
};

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

function refuse(
  d: WriteDeps,
  w: DeltaWrite,
  itemId: DocId | null,
  error: DomainError<WriteCode>,
): Result<never, DomainError<WriteCode>> {
  d.logger.info("delta write refused", {
    projectId: w.projectId,
    changeId: w.changeId,
    itemId,
    code: error.code,
  });
  return err(error);
}

/**
 * One delta write inside `tx`: every check and the lock check run before the
 * first write, because a refusal is returned as a value and the transaction commits.
 */
export async function writeDelta(
  d: WriteDeps,
  tx: DocsTx,
  w: DeltaWrite,
  mode: SpecConcurrency,
): Async<{ itemId: DocId }, WriteCode> {
  const ctx: WriteContext = { living: await tx.living(w.projectId), ops: await tx.ops(w.changeId) };
  const checked = checkWrite(w, ctx);
  if (!checked.ok) return refuse(d, w, "itemId" in w ? w.itemId : null, checked.error);
  const itemId = checked.value.itemId ?? d.ids.next("doc");
  const merged = mergeOp(
    checked.value,
    { projectId: w.projectId, changeId: w.changeId, itemId },
    ctx,
  );
  const locks = mode === "lock" ? wantedLocks(merged, ctx) : [];
  const locked = lockRefusal(await tx.locks(w.projectId), locks, w.changeId, itemId);
  if (locked !== undefined) return refuse(d, w, itemId, locked);
  await store(tx, w, cascade(merged, ctx), locks);
  return ok({ itemId });
}
