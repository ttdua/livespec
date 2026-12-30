import type { ChangeId, DocId, DomainEvent, ProjectId } from "@livespec/contracts";
import type { DeltaOp, DocItem, ItemVersion, SpecConcurrency, SpecLock } from "./domain/records.ts";

/** Operations available inside one repository transaction. */
export interface DocsTx {
  /** Latest non-removed version of each item of the project, sorted by id. */
  living(p: ProjectId): Promise<readonly DocItem[]>;
  /** All versions in version order; `[]` for an unknown item or another project's item. */
  history(p: ProjectId, itemId: DocId): Promise<readonly ItemVersion[]>;
  /** Versions of the given items, by item id (code point) then version; foreign and unknown ids are skipped. */
  histories(p: ProjectId, itemIds: readonly DocId[]): Promise<readonly ItemVersion[]>;
  /** Ops of a change in `seq` order. */
  ops(c: ChangeId): Promise<readonly DeltaOp[]>;
  /** Every op of the project's open changes, by change id then `seq`. */
  openOps(p: ProjectId): Promise<readonly DeltaOp[]>;
  /** Upsert by change + item. */
  putOp(op: DeltaOp): Promise<void>;
  deleteOp(c: ChangeId, itemId: DocId): Promise<void>;
  locks(p: ProjectId): Promise<readonly SpecLock[]>;
  /** No-op when the same row exists for the same change; throws when another change holds it. */
  addLock(l: SpecLock): Promise<void>;
  /** Creates the item row at version 1. */
  insertVersion(p: ProjectId, v: ItemVersion): Promise<void>;
  /** Removes the ops and locks of a change; its revision stays. */
  clearChange(c: ChangeId): Promise<void>;
  /** Raises the delta revision of a change by 1, from 0, and sets the time of its last write. */
  bumpRevision(c: ChangeId, at: Date): Promise<void>;
  /** Delta revision of a change and the time it last rose; nothing before the first write. */
  revision(c: ChangeId): Promise<{ revision: number; updatedAt: Date } | undefined>;
  /** Records a domain event of this transaction; projectors see it before the commit. */
  recordEvent(event: DomainEvent): void;
}

export interface DocsRepository {
  /** Atomic: a rejected `work` rolls back every write. */
  transaction<T>(work: (tx: DocsTx) => Promise<T>): Promise<T>;
}

export interface SpecConcurrencySource {
  mode(p: ProjectId): Promise<SpecConcurrency>;
}

/** A source that answers `mode` for every project. */
export function fixedSpecConcurrency(mode: SpecConcurrency): SpecConcurrencySource {
  return { mode: async () => mode };
}
