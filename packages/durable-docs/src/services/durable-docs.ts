import {
  domainError,
  err,
  ok,
  type Async,
  type ChangeId,
  type Clock,
  type DocId,
  type DomainEvent,
  type EventBus,
  type EventOf,
  type EventPayloads,
  type IdGenerator,
  type Logger,
  type ProjectId,
  type Tracer,
} from "@livespec/contracts";
import { publishAfterCommit } from "@livespec/contracts/app";
import { applyDelta } from "../domain/apply-delta.ts";
import { findConflicts } from "../domain/conflicts.ts";
import type {
  Conflict,
  DeltaOp,
  DocItem,
  DocKind,
  ItemVersion,
  SpecLock,
} from "../domain/records.ts";
import { render, type RenderedFile } from "../domain/render.ts";
import { validate, type ValidationIssue } from "../domain/validate.ts";
import type { DocsRepository, DocsTx, SpecConcurrencySource } from "../ports.ts";
import { applyOnMerge, currentVersions, type ApplyResult } from "./apply.ts";
import { groupOpenDeltas, type OpenDelta } from "./open-deltas.ts";
import { writeDelta, type WriteOutcome } from "./write-delta.ts";

export type { ApplyResult } from "./apply.ts";
export type { OpenDelta } from "./open-deltas.ts";

export type DeltaWrite = { projectId: ProjectId; changeId: ChangeId } & (
  | { op: "add"; kind: DocKind; content: unknown }
  | { op: "change"; itemId: DocId; content: unknown }
  | { op: "remove"; itemId: DocId }
);

export interface DurableDocs {
  living(p: ProjectId): Promise<readonly DocItem[]>;
  preview(p: ProjectId, c: ChangeId): Promise<readonly DocItem[]>;
  history(p: ProjectId, itemId: DocId): Async<readonly ItemVersion[], "not-found">;
  delta(c: ChangeId): Promise<readonly DeltaOp[]>;
  openDeltas(p: ProjectId): Promise<readonly OpenDelta[]>;
  locks(p: ProjectId): Promise<readonly SpecLock[]>;
  validate(p: ProjectId, c?: ChangeId): Promise<readonly ValidationIssue[]>;
  render(p: ProjectId, c?: ChangeId): Promise<readonly RenderedFile[]>;
  conflicts(p: ProjectId, c: ChangeId): Promise<readonly Conflict[]>;
  writeDelta(w: DeltaWrite): Async<{ itemId: DocId }, "invalid-op" | "spec-locked">;
  applyOnMerge(p: ProjectId, c: ChangeId): Async<ApplyResult, "spec-conflict" | "invalid-docs">;
  discard(p: ProjectId, c: ChangeId): Promise<void>;
}

export type DurableDocsDeps = {
  readonly repo: DocsRepository;
  readonly concurrency: SpecConcurrencySource;
  readonly clock: Clock;
  readonly ids: IdGenerator;
  readonly logger: Logger;
  readonly tracer: Tracer;
  readonly bus: EventBus;
};

/**
 * Living docs, or living docs with the change's delta applied. Ops whose target
 * was removed by another change are dropped (they show up as conflicts instead).
 */
async function docsOf(tx: DocsTx, p: ProjectId, c?: ChangeId): Promise<readonly DocItem[]> {
  const living = await tx.living(p);
  if (c === undefined) return living;
  const ids = new Set(living.map((i) => i.id));
  const ops = (await tx.ops(c)).filter((o) => o.op === "add" || ids.has(o.itemId));
  return applyDelta(living, ops);
}

async function changeLocks(tx: DocsTx, p: ProjectId, c: ChangeId): Promise<readonly SpecLock[]> {
  return (await tx.locks(p)).filter((l) => l.changeId === c);
}

function domainEvent<T extends "doc.delta-changed" | "doc.locks-changed">(
  d: DurableDocsDeps,
  projectId: ProjectId,
  type: T,
  payload: EventPayloads[T],
): EventOf<T> {
  return { id: d.ids.next("event"), type, occurredAt: d.clock.now(), projectId, payload };
}

function locksEvents(
  d: DurableDocsDeps,
  p: ProjectId,
  changeId: ChangeId,
  changed: boolean,
): readonly DomainEvent[] {
  return changed ? [domainEvent(d, p, "doc.locks-changed", { changeId })] : [];
}

/** Events of an accepted write: its touched items and, when it took a lock, the lock change. */
function deltaEvents(
  d: DurableDocsDeps,
  p: ProjectId,
  changeId: ChangeId,
  outcome: WriteOutcome,
): readonly DomainEvent[] {
  return [
    domainEvent(d, p, "doc.delta-changed", { changeId, itemIds: outcome.touched }),
    ...locksEvents(d, p, changeId, outcome.newLocks),
  ];
}

export function createDurableDocs(d: DurableDocsDeps): DurableDocs {
  const traced = <T>(method: string, fn: () => Promise<T>): Promise<T> =>
    d.tracer.span(`durable-docs.${method}`, fn);
  const read = <T>(method: string, work: (tx: DocsTx) => Promise<T>): Promise<T> =>
    traced(method, () => d.repo.transaction(work));

  const publish = (events: readonly DomainEvent[]) => publishAfterCommit(d.bus, events, d.logger);

  return {
    living: (p) => read("living", (tx) => tx.living(p)),
    preview: (p, c) => read("preview", (tx) => docsOf(tx, p, c)),
    history: (p, itemId) =>
      read("history", async (tx) => {
        const versions = await tx.history(p, itemId);
        return versions.length === 0
          ? err(domainError("not-found", `unknown item ${itemId}`))
          : ok(versions);
      }),
    delta: (c) => read("delta", (tx) => tx.ops(c)),
    openDeltas: (p) => read("openDeltas", async (tx) => groupOpenDeltas(await tx.openOps(p))),
    locks: (p) => read("locks", (tx) => tx.locks(p)),
    validate: (p, c) => read("validate", async (tx) => validate(await docsOf(tx, p, c))),
    render: (p, c) => read("render", async (tx) => render(await docsOf(tx, p, c))),
    conflicts: (p, c) =>
      read("conflicts", async (tx) => {
        const ops = await tx.ops(c);
        return findConflicts(ops, await currentVersions(tx, p, await tx.living(p), ops));
      }),
    // Logs are written after the transaction resolves, so they describe committed state.
    writeDelta: (w) =>
      traced("writeDelta", async () => {
        const outcome = await d.repo.transaction(async (tx) =>
          writeDelta(d, tx, w, await d.concurrency.mode(w.projectId)),
        );
        const { result, itemId } = outcome;
        if (result.ok) await publish(deltaEvents(d, w.projectId, w.changeId, outcome));
        else {
          const { projectId, changeId } = w;
          const code = result.error.code;
          d.logger.info("delta write refused", { projectId, changeId, itemId, code });
        }
        return result;
      }),
    // Conflicts are checked in every mode, so apply does not read the concurrency mode.
    applyOnMerge: (p, c) =>
      traced("applyOnMerge", async () => {
        const { result, released } = await d.repo.transaction(async (tx) => {
          const held = await changeLocks(tx, p, c);
          return { result: await applyOnMerge(d, tx, p, c), released: held.length > 0 };
        });
        if (result.ok) {
          const events = [...result.value.events, ...locksEvents(d, p, c, released)];
          await publish(events);
          const versions = result.value.versions.length;
          d.logger.info("delta applied", { projectId: p, changeId: c, versions });
        } else {
          const code = result.error.code;
          d.logger.info("delta apply refused", { projectId: p, changeId: c, code });
        }
        return result;
      }),
    discard: (p, c) =>
      traced("discard", async () => {
        const { ops, released } = await d.repo.transaction(async (tx) => {
          const ops = await tx.ops(c);
          const held = await changeLocks(tx, p, c);
          await tx.clearChange(c);
          return { ops, released: held.length > 0 };
        });
        const itemIds = ops.map((o) => o.itemId);
        await publish([
          domainEvent(d, p, "doc.delta-changed", { changeId: c, itemIds }),
          ...locksEvents(d, p, c, released),
        ]);
      }),
  };
}
