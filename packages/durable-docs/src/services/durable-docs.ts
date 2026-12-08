import {
  domainError,
  err,
  ok,
  type Async,
  type ChangeId,
  type Clock,
  type DocId,
  type IdGenerator,
  type Logger,
  type ProjectId,
  type Tracer,
} from "@livespec/contracts";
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
import { writeDelta } from "./write-delta.ts";

export type { ApplyResult } from "./apply.ts";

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
};

/** Living docs, or living docs with the change's delta applied. */
async function docsOf(tx: DocsTx, p: ProjectId, c?: ChangeId): Promise<readonly DocItem[]> {
  const living = await tx.living(p);
  return c === undefined ? living : applyDelta(living, await tx.ops(c));
}

export function createDurableDocs(d: DurableDocsDeps): DurableDocs {
  const traced = <T>(method: string, fn: () => Promise<T>): Promise<T> =>
    d.tracer.span(`durable-docs.${method}`, fn);
  const read = <T>(method: string, work: (tx: DocsTx) => Promise<T>): Promise<T> =>
    traced(method, () => d.repo.transaction(work));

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
    locks: (p) => read("locks", (tx) => tx.locks(p)),
    validate: (p, c) => read("validate", async (tx) => validate(await docsOf(tx, p, c))),
    render: (p, c) => read("render", async (tx) => render(await docsOf(tx, p, c))),
    conflicts: (p, c) =>
      read("conflicts", async (tx) => {
        const ops = await tx.ops(c);
        return findConflicts(ops, await currentVersions(tx, p, await tx.living(p), ops));
      }),
    writeDelta: (w) =>
      read("writeDelta", async (tx) => writeDelta(d, tx, w, await d.concurrency.mode(w.projectId))),
    applyOnMerge: (p, c) =>
      // Conflicts are checked in every mode, so apply does not read the concurrency mode.
      read("applyOnMerge", async (tx) => {
        const result = await applyOnMerge(d, tx, p, c);
        if (result.ok) {
          const versions = result.value.versions.length;
          d.logger.info("delta applied", { projectId: p, changeId: c, versions });
        }
        return result;
      }),
    discard: (p, c) => read("discard", (tx) => tx.clearChange(c)),
  };
}
