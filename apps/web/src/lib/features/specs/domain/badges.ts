import { parseId, type ChangeId, type DocId } from "@livespec/contracts";
import {
  compareCodePoints,
  type DeltaOp,
  type DocItem,
  type OpenDelta,
  type SpecLock,
} from "@livespec/durable-docs";
import type { Badge } from "./types.ts";

export type BadgeInput = {
  readonly living: readonly DocItem[];
  readonly locks: readonly SpecLock[];
  readonly open: readonly OpenDelta[];
  readonly names: ReadonlyMap<ChangeId, string>;
};

/** The changes working on each living item (design D4). */
class ChangeIndex {
  readonly changesOf = new Map<DocId, Set<ChangeId>>();
  private readonly items = new Map<DocId, DocItem>();
  private readonly requirementsOf = new Map<DocId, DocId[]>();

  constructor(living: readonly DocItem[]) {
    for (const item of living) {
      this.items.set(item.id, item);
      if (item.kind !== "requirement") continue;
      const list = this.requirementsOf.get(item.content.capabilityId) ?? [];
      list.push(item.id);
      this.requirementsOf.set(item.content.capabilityId, list);
    }
  }

  get(id: DocId): DocItem | undefined {
    return this.items.get(id);
  }

  /** The id of the living product or constraints item, if any. */
  singleton(kind: "product" | "constraints"): DocId | undefined {
    return [...this.items.values()].find((item) => item.kind === kind)?.id;
  }

  /** Badges a living item; an id that is not living gets nothing. */
  mark(id: DocId, change: ChangeId): void {
    if (!this.items.has(id)) return;
    const set = this.changesOf.get(id) ?? new Set<ChangeId>();
    set.add(change);
    this.changesOf.set(id, set);
  }

  /** Badges the item, and its capability when it is a requirement. */
  markUp(id: DocId, change: ChangeId): void {
    this.mark(id, change);
    const item = this.items.get(id);
    if (item?.kind === "requirement") this.mark(item.content.capabilityId, change);
  }

  /** Badges a capability and each of its requirements. */
  markWhole(capabilityId: DocId, change: ChangeId): void {
    this.mark(capabilityId, change);
    for (const requirement of this.requirementsOf.get(capabilityId) ?? []) {
      this.mark(requirement, change);
    }
  }
}

function applyLock(index: ChangeIndex, lock: SpecLock): void {
  if (lock.scope === "capability") {
    const target = lock.capabilityId ?? idOfKey(lock.key);
    if (target !== undefined) index.markWhole(target, lock.changeId);
    return;
  }
  const target =
    lock.key === "product" || lock.key === "constraints"
      ? index.singleton(lock.key)
      : idOfKey(lock.key);
  if (target !== undefined) index.markUp(target, lock.changeId);
  // A lock on a requirement that is not living yet still belongs to its capability.
  if (lock.capabilityId !== null) index.mark(lock.capabilityId, lock.changeId);
}

/** Lock keys other than "product" / "constraints" are doc ids; an invalid key matches nothing. */
function idOfKey(key: string): DocId | undefined {
  const parsed = parseId("doc", key);
  return parsed.ok ? parsed.value : undefined;
}

function renamesCapability(index: ChangeIndex, op: DeltaOp): boolean {
  if (op.kind !== "capability" || op.op !== "change" || op.content === null) return false;
  const living = index.get(op.itemId);
  return living?.kind === "capability" && op.content.name !== living.content.name;
}

function applyOp(index: ChangeIndex, op: DeltaOp): void {
  if (op.kind === "capability") {
    if (op.op === "remove" || renamesCapability(index, op)) index.markWhole(op.itemId, op.changeId);
    else index.mark(op.itemId, op.changeId);
    return;
  }
  if (op.kind === "requirement") {
    index.markUp(op.itemId, op.changeId);
    if (op.op === "add" && op.content !== null) index.mark(op.content.capabilityId, op.changeId);
    return;
  }
  index.mark(op.itemId, op.changeId);
}

function toBadges(changes: ReadonlySet<ChangeId>, names: ReadonlyMap<ChangeId, string>): Badge[] {
  return [...changes]
    .map((changeId): Badge => ({ changeId, name: names.get(changeId) ?? changeId }))
    .toSorted(
      (a, b) => compareCodePoints(a.name, b.name) || compareCodePoints(a.changeId, b.changeId),
    );
}

/** Badges of the living items being changed; an item with none is absent. */
export function badgesFor(input: BadgeInput): ReadonlyMap<DocId, readonly Badge[]> {
  const index = new ChangeIndex(input.living);
  for (const lock of input.locks) applyLock(index, lock);
  for (const delta of input.open) for (const op of delta.ops) applyOp(index, op);
  return new Map([...index.changesOf].map(([id, set]) => [id, toBadges(set, input.names)]));
}
