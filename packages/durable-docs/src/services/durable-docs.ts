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
  type IdGenerator,
  type Logger,
  type ProjectId,
  type Tracer,
} from "@livespec/contracts";
import { publishAfterCommit } from "@livespec/contracts/app";
import { applyDelta } from "../domain/apply-delta.ts";
import { findConflicts } from "../domain/conflicts.ts";
import type { Conflict, DeltaOp, DocItem, ItemVersion, SpecLock } from "../domain/records.ts";
import { render, type RenderedFile } from "../domain/render.ts";
import { validate, type ValidationIssue } from "../domain/validate.ts";
import type { DocsRepository, DocsTx, SpecConcurrencySource } from "../ports.ts";
import { currentVersions, type ApplyResult } from "./apply.ts";
import { applyAndRelease, deltaEvents, discardChange } from "./change-lifecycle.ts";
import { groupOpenDeltas, type OpenDelta } from "./open-deltas.ts";
import { writeDelta } from "./write-delta.ts";

export type { ApplyResult } from "./apply.ts";
export type { OpenDelta } from "./open-deltas.ts";

export type DeltaWrite = { projectId: ProjectId; changeId: ChangeId } & (
  | { op: "add"; kind: string; content: unknown }
  /** `kind`, when given, must be the item's own kind, or the write is `invalid-op`. */
  | { op: "change"; itemId: DocId; kind?: string; content: unknown }
  | { op: "remove"; itemId: DocId }
);

/** A change's draft delta: its operations with its revision and the time of the last write. */
export type SpecDraft = {
  readonly revision: number;
  readonly updatedAt: Date;
  readonly ops: readonly DeltaOp[];
};

export interface DurableDocs {
  /** The change's draft in the project; nothing when it has no operation there. */
  draft(p: ProjectId, c: ChangeId): Promise<SpecDraft | undefined>;
  living(p: ProjectId): Promise<readonly DocItem[]>;
  preview(p: ProjectId, c: ChangeId): Promise<readonly DocItem[]>;
  history(p: ProjectId, itemId: DocId): Async<readonly ItemVersion[], "not-found">;
  histories(p: ProjectId, itemIds: readonly DocId[]): Promise<readonly ItemVersion[]>;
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

async function draftOf(tx: DocsTx, p: ProjectId, c: ChangeId): Promise<SpecDraft | undefined> {
  const ops = (await tx.ops(c)).filter((o) => o.projectId === p);
  if (ops.length === 0) return undefined;
  const revision = await tx.revision(c);
  if (revision === undefined) throw new Error(`corrupt delta of change ${c}: no revision`);
  return { ...revision, ops };
}

export function createDurableDocs(d: DurableDocsDeps): DurableDocs {
  const traced = <T>(method: string, fn: () => Promise<T>): Promise<T> =>
    d.tracer.span(`durable-docs.${method}`, fn);
  const read = <T>(method: string, work: (tx: DocsTx) => Promise<T>): Promise<T> =>
    traced(method, () => d.repo.transaction(work));

  const publish = (events: readonly DomainEvent[]) => publishAfterCommit(d.bus, events, d.logger);

  return {
    draft: (p, c) => read("draft", (tx) => draftOf(tx, p, c)),
    living: (p) => read("living", (tx) => tx.living(p)),
    preview: (p, c) => read("preview", (tx) => docsOf(tx, p, c)),
    history: (p, itemId) =>
      read("history", async (tx) => {
        const versions = await tx.history(p, itemId);
        return versions.length === 0
          ? err(domainError("not-found", `unknown item ${itemId}`))
          : ok(versions);
      }),
    histories: (p, itemIds) => read("histories", (tx) => tx.histories(p, itemIds)),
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
        if (result.ok) {
          await publish(deltaEvents(d, w.projectId, w.changeId, outcome));
        } else {
          const { projectId, changeId } = w;
          const code = result.error.code;
          d.logger.info("delta write refused", { projectId, changeId, itemId, code });
        }
        return result;
      }),
    // Conflicts are checked in every mode, so apply does not read the concurrency mode.
    applyOnMerge: (p, c) => traced("applyOnMerge", () => applyAndRelease(d, p, c)),
    discard: (p, c) => traced("discard", () => discardChange(d, p, c)),
  };
}
