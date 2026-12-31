import type { ChangeId, DocId, DomainEvent, ProjectId } from "@livespec/contracts";
import type { DeltaOp, DocItem, ItemVersion, SpecLock } from "../../src/domain/records.ts";
import { toDocItem } from "../../src/domain/content.ts";
import { compareCodePoints } from "../../src/domain/text.ts";
import type { DocsRepository, DocsTx } from "../../src/ports.ts";

type State = {
  items: Map<DocId, ProjectId>;
  versions: ItemVersion[];
  ops: DeltaOp[];
  locks: SpecLock[];
  revisions: Map<ChangeId, { revision: number; updatedAt: Date }>;
};

const emptyState = (): State => ({
  items: new Map(),
  versions: [],
  ops: [],
  locks: [],
  revisions: new Map(),
});

class InMemoryTx implements DocsTx {
  constructor(
    private readonly state: State,
    private readonly failFor: ReadonlySet<DocId>,
    private readonly events: DomainEvent[],
  ) {}

  async living(p: ProjectId): Promise<readonly DocItem[]> {
    const latest = new Map<DocId, ItemVersion>();
    for (const v of this.state.versions) {
      if (this.state.items.get(v.itemId) !== p) continue;
      const current = latest.get(v.itemId);
      if (current === undefined || v.version > current.version) latest.set(v.itemId, v);
    }
    return [...latest.values()]
      .filter((v) => !v.removed)
      .toSorted((a, b) => compareCodePoints(a.itemId, b.itemId))
      .map((v) => toDocItem(structuredClone(v)));
  }

  async history(p: ProjectId, itemId: DocId): Promise<readonly ItemVersion[]> {
    if (this.state.items.get(itemId) !== p) return [];
    return structuredClone(
      this.state.versions
        .filter((v) => v.itemId === itemId)
        .toSorted((a, b) => a.version - b.version),
    );
  }

  async histories(p: ProjectId, itemIds: readonly DocId[]): Promise<readonly ItemVersion[]> {
    const wanted = new Set(itemIds);
    return structuredClone(
      this.state.versions
        .filter((v) => wanted.has(v.itemId) && this.state.items.get(v.itemId) === p)
        .toSorted((a, b) => compareCodePoints(a.itemId, b.itemId) || a.version - b.version),
    );
  }

  async openOps(p: ProjectId): Promise<readonly DeltaOp[]> {
    return structuredClone(
      this.state.ops
        .filter((o) => o.projectId === p)
        .toSorted((a, b) => compareCodePoints(a.changeId, b.changeId) || a.seq - b.seq),
    );
  }

  async ops(c: ChangeId): Promise<readonly DeltaOp[]> {
    return structuredClone(
      this.state.ops.filter((o) => o.changeId === c).toSorted((a, b) => a.seq - b.seq),
    );
  }

  async putOp(op: DeltaOp): Promise<void> {
    const rest = this.state.ops.filter((o) => o.changeId !== op.changeId || o.itemId !== op.itemId);
    this.state.ops = [...rest, structuredClone(op)];
  }

  async deleteOp(c: ChangeId, itemId: DocId): Promise<void> {
    this.state.ops = this.state.ops.filter((o) => o.changeId !== c || o.itemId !== itemId);
  }

  async locks(p: ProjectId): Promise<readonly SpecLock[]> {
    return this.state.locks
      .filter((l) => l.projectId === p)
      .toSorted((a, b) => compareCodePoints(a.key, b.key) || compareCodePoints(a.scope, b.scope));
  }

  async addLock(l: SpecLock): Promise<void> {
    const held = this.state.locks.find(
      (x) => x.projectId === l.projectId && x.key === l.key && x.scope === l.scope,
    );
    if (held === undefined) this.state.locks.push(structuredClone(l));
    else if (held.changeId !== l.changeId) {
      throw new Error(`lock ${l.key} is held by ${held.changeId}`);
    }
  }

  async insertVersion(p: ProjectId, v: ItemVersion): Promise<void> {
    if (this.failFor.has(v.itemId)) throw new Error(`injected failure for ${v.itemId}`);
    const known = this.state.items.has(v.itemId);
    if (v.version === 1 && known) throw new Error(`item ${v.itemId} already exists`);
    if (v.version > 1 && !known) throw new Error(`unknown item ${v.itemId}`);
    if (this.state.versions.some((x) => x.itemId === v.itemId && x.version === v.version)) {
      throw new Error(`duplicate version ${v.itemId}@${v.version}`);
    }
    if (v.version === 1) this.state.items.set(v.itemId, p);
    this.state.versions.push(structuredClone(v));
  }

  recordEvent(event: DomainEvent): void {
    this.events.push(structuredClone(event));
  }

  async bumpRevision(c: ChangeId, at: Date): Promise<void> {
    const revision = (this.state.revisions.get(c)?.revision ?? 0) + 1;
    this.state.revisions.set(c, { revision, updatedAt: new Date(at) });
  }

  async revision(c: ChangeId): Promise<{ revision: number; updatedAt: Date } | undefined> {
    return structuredClone(this.state.revisions.get(c));
  }

  async clearChange(c: ChangeId): Promise<void> {
    this.state.ops = this.state.ops.filter((o) => o.changeId !== c);
    this.state.locks = this.state.locks.filter((l) => l.changeId !== c);
  }
}

/** In-memory `DocsRepository`: serialised transactions on a copy, committed on success. */
export class InMemoryDocsRepository implements DocsRepository {
  #state = emptyState();
  #failFor = new Set<DocId>();
  #chain: Promise<unknown> = Promise.resolve();
  #recorded: DomainEvent[] = [];

  /** Events of committed transactions, in order. */
  get recorded(): readonly DomainEvent[] {
    return this.#recorded;
  }

  /** Makes `insertVersion` for this item throw. */
  failVersionInsertFor(itemId: DocId): void {
    this.#failFor.add(itemId);
  }

  transaction<T>(work: (tx: DocsTx) => Promise<T>): Promise<T> {
    const run = async (): Promise<T> => {
      const copy = structuredClone(this.#state);
      const events: DomainEvent[] = [];
      const value = await work(new InMemoryTx(copy, this.#failFor, events));
      this.#state = copy;
      this.#recorded.push(...events);
      return value;
    };
    const result = this.#chain.then(run, run);
    this.#chain = result.catch(() => undefined);
    return result;
  }
}
