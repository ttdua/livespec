import {
  domainError,
  err,
  ok,
  type Async,
  type ChangeId,
  type Clock,
  type DocId,
  type EventOf,
  type IdGenerator,
  type ProjectId,
} from "@livespec/contracts";
import { applyDelta } from "../domain/apply-delta.ts";
import { findConflicts, type CurrentVersions } from "../domain/conflicts.ts";
import type { DeltaOp, DocItem, PlannedVersion } from "../domain/records.ts";
import { validate } from "../domain/validate.ts";
import type { DocsTx } from "../ports.ts";
import { livingRequirementsOf } from "./cascade.ts";

export type ApplyResult = {
  readonly versions: readonly { itemId: DocId; version: number }[];
  readonly events: readonly EventOf<"doc.version-created">[];
};

export type ApplyDeps = { readonly clock: Clock; readonly ids: IdGenerator };

/** Latest versions (removed included) of every item the ops touch or cascade to. */
export async function currentVersions(
  tx: DocsTx,
  p: ProjectId,
  living: readonly DocItem[],
  ops: readonly DeltaOp[],
): Promise<CurrentVersions> {
  const ids = new Set<DocId>();
  for (const op of ops) {
    ids.add(op.itemId);
    for (const b of op.requirementBases ?? []) ids.add(b.itemId);
  }
  const latest = new Map<DocId, number>();
  for (const id of ids) {
    const history = await tx.history(p, id);
    const last = history.at(-1);
    if (last !== undefined) latest.set(id, last.version);
  }
  return {
    version: (itemId) => latest.get(itemId),
    requirementsOf: (capabilityId) => livingRequirementsOf(capabilityId, living),
  };
}

function removedVersion(item: DocItem): PlannedVersion {
  const { id: itemId, ...rest } = item;
  return { ...rest, itemId, version: item.version + 1, removed: true };
}

/** One version per op in `seq` order; content (and decision numbers) from `applyDelta`. */
function opVersions(
  before: ReadonlyMap<DocId, DocItem>,
  ops: readonly DeltaOp[],
  result: readonly DocItem[],
): PlannedVersion[] {
  const after = new Map(result.map((i) => [i.id, i]));
  const planned: PlannedVersion[] = [];
  for (const op of ops.toSorted((a, b) => a.seq - b.seq)) {
    const prior = before.get(op.itemId);
    const next = after.get(op.itemId);
    if (op.op === "remove" && prior !== undefined) planned.push(removedVersion(prior));
    if (op.op === "remove" || next === undefined) continue;
    const { id: itemId, ...rest } = next;
    planned.push({ ...rest, itemId, version: (prior?.version ?? 0) + 1, removed: false });
  }
  return planned;
}

/** A removed version per living requirement of each removed capability, by id. */
function cascadeVersions(
  before: ReadonlyMap<DocId, DocItem>,
  ops: readonly DeltaOp[],
  written: Set<DocId>,
): PlannedVersion[] {
  const planned: PlannedVersion[] = [];
  for (const op of ops.filter((o) => o.kind === "capability" && o.op === "remove")) {
    for (const r of livingRequirementsOf(op.itemId, [...before.values()])) {
      const item = before.get(r.itemId);
      if (item !== undefined && !written.has(r.itemId)) planned.push(removedVersion(item));
      written.add(r.itemId);
    }
  }
  return planned;
}

/** Versions an apply writes, in write order: ops by `seq`, then cascaded removals. */
function plannedVersions(
  living: readonly DocItem[],
  ops: readonly DeltaOp[],
  result: readonly DocItem[],
): readonly PlannedVersion[] {
  const before = new Map(living.map((i) => [i.id, i]));
  const fromOps = opVersions(before, ops, result);
  const written = new Set(fromOps.map((v) => v.itemId));
  return [...fromOps, ...cascadeVersions(before, ops, written)];
}

function eventsFor(
  d: ApplyDeps,
  p: ProjectId,
  versions: ApplyResult["versions"],
  occurredAt: Date,
): ApplyResult["events"] {
  return versions.map((v) => ({
    id: d.ids.next("event"),
    type: "doc.version-created",
    occurredAt,
    projectId: p,
    payload: { docId: v.itemId, version: v.version },
  }));
}

/** Removes a change's delta and locks; the revision rises when the delta held an operation. */
export async function clearDelta(
  tx: DocsTx,
  c: ChangeId,
  ops: readonly DeltaOp[],
  at: Date,
): Promise<void> {
  if (ops.length > 0) await tx.bumpRevision(c, at);
  await tx.clearChange(c);
}

/** Applies a change's delta inside `tx`; a refusal returns before the first write. */
export async function applyOnMerge(
  d: ApplyDeps,
  tx: DocsTx,
  p: ProjectId,
  c: ChangeId,
): Async<ApplyResult, "spec-conflict" | "invalid-docs"> {
  const living = await tx.living(p);
  const ops = await tx.ops(c);
  const conflicts = findConflicts(ops, await currentVersions(tx, p, living, ops));
  if (conflicts.length > 0) {
    return err(domainError("spec-conflict", "delta has conflicts", { conflicts }));
  }
  const result = applyDelta(living, ops);
  const issues = validate(result);
  if (issues.length > 0) {
    return err(domainError("invalid-docs", "docs with the delta applied are invalid", { issues }));
  }
  const createdAt = d.clock.now();
  const planned = plannedVersions(living, ops, result);
  for (const v of planned) await tx.insertVersion(p, { ...v, changeId: c, createdAt });
  await clearDelta(tx, c, ops, createdAt);
  const versions = planned.map((v) => ({ itemId: v.itemId, version: v.version }));
  const events = eventsFor(d, p, versions, createdAt);
  for (const event of events) tx.recordEvent(event);
  return ok({ versions, events });
}
