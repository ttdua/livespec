import { ok, type ChangeId, type ProjectId } from "@livespec/contracts";
import type { Actor, Change } from "../domain/change.ts";
import { decideAuthoring } from "../domain/authoring.ts";
import { decideCreate, type CreateContext } from "../domain/create.ts";
import { decideAppendContext } from "../domain/lifecycle.ts";
import { validateNewChange, type NewChange } from "../domain/validate-change.ts";
import { factsOf, unitRepo, type ChangeUnit, type ChangesServiceDeps } from "./deps.ts";
import type { BoundGates } from "./ports.ts";
import { notFound, recordSteps, type ChangeResult } from "./run-command.ts";

/** Thrown when `insert` hits the unique name or key index; the service retries `create` once. */
export class InsertConflict extends Error {}

export type ChangeStage = "not-started" | "started" | "closed";

/** Validates, then creates inside the caller's unit (see `createValidatedInUnit`). */
export async function createInUnit(
  deps: ChangesServiceDeps,
  unit: ChangeUnit,
  input: unknown,
  actor: Actor,
): Promise<ChangeResult<Change>> {
  const valid = validateNewChange(input);
  if (!valid.ok) return valid;
  return createValidatedInUnit(deps, unit, valid.value, actor);
}

/** Key lookup, names, decide, insert and steps, all through `unit`; never opens a unit. */
export async function createValidatedInUnit(
  deps: ChangesServiceDeps,
  unit: ChangeUnit,
  input: NewChange,
  actor: Actor,
): Promise<ChangeResult<Change>> {
  const repo = unitRepo(deps, unit);
  if (input.key !== undefined) {
    const existing = await repo.byKey(input.projectId, input.key);
    if (existing !== undefined) return ok(existing);
  }
  const followUp = input.followUpOf === undefined ? undefined : await repo.get(input.followUpOf);
  const gathered: Omit<CreateContext, "taken"> = {
    dependencies: await repo.byIds(input.dependsOn),
    ...(followUp && { followUp }),
  };
  const taken = await repo.names(input.projectId);
  const id = deps.ids.next("change");
  const decision = decideCreate(input, id, { ...gathered, taken }, factsOf(deps, actor));
  if (!decision.ok) return decision;
  const { change } = decision.value;
  await repo.insert(change, input.key).catch((cause: unknown) => {
    throw new InsertConflict(`change ${change.name} conflicts with a stored change`, { cause });
  });
  await recordSteps(repo, unit, change, decision.value);
  return ok(change);
}

export async function appendContextInUnit(
  deps: ChangesServiceDeps,
  unit: ChangeUnit,
  id: ChangeId,
  note: string,
  actor: Actor,
): Promise<ChangeResult<Change>> {
  const repo = unitRepo(deps, unit);
  const before = await repo.get(id);
  if (before === undefined) return notFound(id);
  const decision = decideAppendContext(before, note, factsOf(deps, actor));
  if (!decision.ok) return decision;
  const { change } = decision.value;
  if (change.version !== before.version && !(await repo.save(change, before.version))) {
    throw new Error(`change ${id} changed inside its unit`);
  }
  await recordSteps(repo, unit, change, decision.value);
  return ok(change);
}

/** Whether the gate of a started change's current phase iteration is approved. */
export async function approvedNow(gates: BoundGates, change: Change): Promise<boolean> {
  if (change.state.stage !== "started") return false;
  const { phaseId, iteration } = change.state.phase;
  return gates.approved(change.id, phaseId, iteration);
}

/**
 * Applies the authoring rule (`decideAuthoring`) to the change and the approval of its current
 * gate, both read through the caller's unit; answers the change.
 */
export async function checkAuthoringInUnit(
  deps: Pick<ChangesServiceDeps, "repos">,
  unit: ChangeUnit,
  gates: BoundGates,
  id: ChangeId,
): Promise<ChangeResult<Change>> {
  const change = await deps.repos(unit.trx).get(id);
  if (change === undefined) return notFound(id);
  const decision = decideAuthoring(change, await approvedNow(gates, change));
  return decision.ok ? ok(change) : decision;
}

export async function stagesInUnit(
  deps: ChangesServiceDeps,
  unit: ChangeUnit,
  projectId: ProjectId,
  ids: readonly ChangeId[],
): Promise<ReadonlyMap<ChangeId, { name: string; stage: ChangeStage } | "missing">> {
  const found = new Map(
    (await unitRepo(deps, unit).byIds(ids))
      .filter((c) => c.projectId === projectId)
      .map((c) => [c.id, c]),
  );
  return new Map(
    ids.map((id) => {
      const change = found.get(id);
      return [
        id,
        change === undefined ? "missing" : { name: change.name, stage: change.state.stage },
      ];
    }),
  );
}
