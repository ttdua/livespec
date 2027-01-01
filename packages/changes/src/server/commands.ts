import { domainError, err, type ChangeId, type Priority, type Span } from "@livespec/contracts";
import { publishAfterCommit } from "@livespec/contracts/app";
import type { Actor, Change } from "../domain/change.ts";
import { requireOpen, type Decision } from "../domain/decision.ts";
import {
  decideAbandon,
  decideDependencies,
  decideInterrupt,
  decidePause,
  decidePriority,
  decideResume,
} from "../domain/lifecycle.ts";
import { validateNewChange, type NewChange } from "../domain/validate-change.ts";
import { factsOf, readRepo, type ChangesServiceDeps } from "./deps.ts";
import { InsertConflict, appendContextInUnit, createValidatedInUnit } from "./in-unit.ts";
import { messageEffect } from "./messages.ts";
import { closeMainSession, logPortFailure } from "./port-effects.ts";
import {
  fromDecision,
  mergeInProgress,
  noFacts,
  notFound,
  refused,
  runCommand,
  type ChangeResult,
  type Effect,
  type UnitContext,
} from "./run-command.ts";

async function insertNew(
  deps: ChangesServiceDeps,
  input: NewChange,
  actor: Actor,
): Promise<ChangeResult<Change>> {
  const { value, events } = await deps.units.transact((unit) =>
    createValidatedInUnit(deps, unit, input, actor),
  );
  await publishAfterCommit(deps.bus, events, deps.logger);
  return value;
}

export async function create(
  deps: ChangesServiceDeps,
  span: Span,
  input: unknown,
  actor: Actor,
): Promise<ChangeResult<Change>> {
  const valid = validateNewChange(input);
  if (!valid.ok) return valid;
  span.setAttribute("project.id", valid.value.projectId);
  const created = await insertOnceRetried(deps, valid.value, actor);
  if (created.ok) span.setAttribute("change.id", created.value.id);
  return created;
}

async function insertOnceRetried(
  deps: ChangesServiceDeps,
  input: NewChange,
  actor: Actor,
): Promise<ChangeResult<Change>> {
  try {
    return await insertNew(deps, input, actor);
  } catch (error) {
    if (!(error instanceof InsertConflict)) throw error;
    // Names are read inside the unit, so this only guards against an outside writer.
    return insertNew(deps, input, actor);
  }
}

/** A command over one change with no port facts, decided from the reloaded change. */
async function simple(
  deps: ChangesServiceDeps,
  span: Span,
  id: ChangeId,
  actor: Actor,
  decide: (change: Change, ctx: UnitContext) => Effect<Change> | Promise<Effect<Change>>,
) {
  const ran = await runCommand(deps, span, id, {
    actor,
    gather: noFacts,
    decide: (change, _facts, ctx) => decide(change, ctx),
  });
  return ran.result;
}

export async function appendContext(
  deps: ChangesServiceDeps,
  span: Span,
  id: ChangeId,
  note: string,
  actor: Actor,
): Promise<ChangeResult<Change>> {
  const known = await readRepo(deps).get(id);
  if (known !== undefined) span.setAttribute("project.id", known.projectId);
  const { value, events } = await deps.units.transact((unit) =>
    appendContextInUnit(deps, unit, id, note, actor),
  );
  await publishAfterCommit(deps.bus, events, deps.logger);
  return value;
}

export const pause = (deps: ChangesServiceDeps, span: Span, id: ChangeId, actor: Actor) =>
  simple(deps, span, id, actor, (c, { f }) => fromDecision(decidePause(c, f)));

/** The effect of a Resume; one that ends a pause stores the message to the main agent. */
function fromResume(before: Change, decision: Decision): Effect<Change> {
  const effect = fromDecision(decision);
  if (effect.next === undefined || effect.next.version === before.version) return effect;
  const { id, version } = effect.next;
  return { ...effect, effects: [messageEffect(id, { kind: "resumed", version })] };
}

export const resume = (deps: ChangesServiceDeps, span: Span, id: ChangeId, actor: Actor) =>
  simple(deps, span, id, actor, (c, { f }) => fromResume(c, decideResume(c, f)));

export const setPriority = (
  deps: ChangesServiceDeps,
  span: Span,
  id: ChangeId,
  priority: Priority,
  actor: Actor,
) => simple(deps, span, id, actor, (c, { f }) => fromDecision(decidePriority(c, priority, f)));

async function decideNewDependencies(
  change: Change,
  ids: readonly ChangeId[],
  { repo, f }: UnitContext,
): Promise<Effect<Change>> {
  const open = requireOpen(change);
  if (!open.ok) return refused(open.error);
  const known = new Set(
    (await repo.byIds(ids)).filter((c) => c.projectId === change.projectId).map((c) => c.id),
  );
  const missing = ids.filter((dep) => !known.has(dep));
  if (missing.length > 0) {
    return refused(
      domainError("dependency-not-found", "a dependency is not a change of the project", {
        dependencies: missing,
      }),
    );
  }
  const graph = new Map((await repo.byProject(change.projectId)).map((c) => [c.id, c.dependsOn]));
  return fromDecision(decideDependencies(change, ids, graph, f));
}

export const setDependencies = (
  deps: ChangesServiceDeps,
  span: Span,
  id: ChangeId,
  ids: readonly ChangeId[],
  actor: Actor,
) => simple(deps, span, id, actor, (c, ctx) => decideNewDependencies(c, ids, ctx));

/** An abandon decided on the change, then closed through the port; either refusal writes nothing. */
async function abandonInUnit(change: Change, { f, closing }: UnitContext): Promise<Effect<Change>> {
  const effect = fromDecision(decideAbandon(change, f));
  if (!effect.result.ok) return effect;
  const { id: changeId, projectId } = change;
  const closed = await closing.abandoned({ projectId, changeId });
  return closed === "done" ? effect : mergeInProgress();
}

export async function abandon(deps: ChangesServiceDeps, span: Span, id: ChangeId, actor: Actor) {
  const ran = await runCommand(deps, span, id, {
    actor,
    gather: noFacts,
    decide: (change, _facts, ctx) => abandonInUnit(change, ctx),
  });
  if (ran.result.ok && ran.before !== undefined) await closeMainSession(deps, ran.before);
  return ran.result;
}

/** Refusals come from the read before any port call; a port failure writes nothing. */
export async function interrupt(deps: ChangesServiceDeps, span: Span, id: ChangeId, actor: Actor) {
  const read = await readRepo(deps).get(id);
  if (read === undefined) return notFound(id);
  span.setAttribute("project.id", read.projectId);
  const checked = decideInterrupt(read, factsOf(deps, actor));
  if (!checked.ok) return checked;
  const interrupted = await deps.sessions.interrupt(id);
  if (!interrupted.ok) {
    logPortFailure(deps, "MainSessions.interrupt", read, interrupted.error.code);
    return err(domainError("session-unavailable", "the main session is unavailable"));
  }
  return simple(deps, span, id, actor, (c, { f }) => fromDecision(decideInterrupt(c, f)));
}
