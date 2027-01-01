import type { Async, ChangeId, DocId, DomainEvent, ProjectId } from "@livespec/contracts";
import type { UnitOfWork } from "@livespec/store";
import type { DocItem } from "../domain/records.ts";
import { validate, type ValidationIssue } from "../domain/validate.ts";
import { docsTxOf } from "../store/docs-repository.ts";
import type { DocsDb } from "../store/schema.ts";
import type { ApplyDeps, ApplyResult } from "./apply.ts";
import { applyInTx, deltaEvents, discardInTx } from "./change-lifecycle.ts";
import { docsOf, draftOf } from "./draft.ts";
import type { DeltaWrite, DurableDocsDeps, SpecDraft } from "./durable-docs.ts";
import { writeDelta } from "./write-delta.ts";

/** What writing or closing a delta inside a caller's unit needs. */
export type DocsInUnitDeps = ApplyDeps;

/** A unit of work whose database includes the docs tables. */
export type DocsUnit = UnitOfWork<DocsDb, DomainEvent>;

/**
 * Applies a change's delta inside the caller's unit, reading and writing only through it, and
 * records the version and lock events on the unit. A refusal has written and recorded nothing.
 * The caller publishes the unit's events after commit.
 */
export async function applyDeltaInUnit(
  deps: DocsInUnitDeps,
  unit: DocsUnit,
  p: ProjectId,
  c: ChangeId,
): Async<ApplyResult, "spec-conflict" | "invalid-docs"> {
  const { result, released } = await applyInTx(deps, docsTxOf(unit), p, c);
  for (const event of released) unit.recordEvent(event);
  return result;
}

/**
 * Clears a change's delta and locks inside the caller's unit, writing only through it, and
 * records the touched items and the lock release on the unit. The caller publishes the unit's
 * events after commit.
 */
export async function discardDeltaInUnit(
  deps: DocsInUnitDeps,
  unit: DocsUnit,
  p: ProjectId,
  c: ChangeId,
): Promise<void> {
  const events = await discardInTx(deps, docsTxOf(unit), p, c);
  for (const event of events) unit.recordEvent(event);
}

/**
 * One delta write inside the caller's unit, with the rules, refusals, locks and events of
 * `DurableDocs.writeDelta`, reading and writing only through the unit. `concurrency.mode` must
 * not read the database. An accepted write records its events on the unit, which the caller
 * publishes after commit; a refusal has written and recorded nothing.
 */
export async function writeDeltaInUnit(
  deps: DocsInUnitDeps & Pick<DurableDocsDeps, "concurrency">,
  unit: DocsUnit,
  w: DeltaWrite,
): Async<{ itemId: DocId }, "invalid-op" | "spec-locked"> {
  const mode = await deps.concurrency.mode(w.projectId);
  const outcome = await writeDelta(deps, docsTxOf(unit), w, mode);
  if (outcome.result.ok) {
    const events = deltaEvents(deps, w.projectId, w.changeId, outcome);
    for (const event of events) unit.recordEvent(event);
  }
  return outcome.result;
}

/** Whether the change's delta holds an operation, as the unit sees it. */
export async function hasDeltaInUnit(unit: DocsUnit, c: ChangeId): Promise<boolean> {
  return (await docsTxOf(unit).ops(c)).length > 0;
}

/** The change's draft as the unit sees it, as `DurableDocs.draft` answers it. */
export function draftInUnit(
  unit: DocsUnit,
  p: ProjectId,
  c: ChangeId,
): Promise<SpecDraft | undefined> {
  return draftOf(docsTxOf(unit), p, c);
}

/** The validation issues of the docs with the change's delta applied, as the unit sees them. */
export async function docIssuesInUnit(
  unit: DocsUnit,
  p: ProjectId,
  c: ChangeId,
): Promise<readonly ValidationIssue[]> {
  return validate(await docsOf(docsTxOf(unit), p, c));
}

/** The project's living docs as the unit sees them, as `DurableDocs.living` answers them. */
export function livingInUnit(unit: DocsUnit, p: ProjectId): Promise<readonly DocItem[]> {
  return docsOf(docsTxOf(unit), p);
}

/** The living docs with the change's delta applied, as `DurableDocs.preview` answers them. */
export function previewInUnit(
  unit: DocsUnit,
  p: ProjectId,
  c: ChangeId,
): Promise<readonly DocItem[]> {
  return docsOf(docsTxOf(unit), p, c);
}
