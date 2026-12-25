import type { Async, ChangeId, DomainEvent, ProjectId } from "@livespec/contracts";
import type { UnitOfWork } from "@livespec/store";
import { docsTxOf } from "../store/docs-repository.ts";
import type { DocsDb } from "../store/schema.ts";
import type { ApplyDeps, ApplyResult } from "./apply.ts";
import { applyInTx, discardInTx } from "./change-lifecycle.ts";

/** What closing a delta inside a caller's unit needs. */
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
