import { domainError, err, ok, type ChangeId, type Priority, type Span } from "@livespec/contracts";
import { publishAfterCommit } from "@livespec/contracts/app";
import { transact } from "@livespec/store";
import type { Actor, Change } from "../domain/change.ts";
import { decideCreate, type CreateContext } from "../domain/create.ts";
import { requireOpen } from "../domain/decision.ts";
import {
  decideAbandon,
  decideAppendContext,
  decideDependencies,
  decideInterrupt,
  decidePause,
  decidePriority,
  decideResume,
} from "../domain/lifecycle.ts";
import { validateNewChange, type NewChange } from "../domain/validate-change.ts";
import { factsOf, readRepo, unitRepo, type ChangeUnit, type ChangesServiceDeps } from "./deps.ts";
import { closeMainSession, logPortFailure, mainSessionOf } from "./port-effects.ts";
import {
  fromDecision,
  noFacts,
  notFound,
  recordSteps,
  refused,
  runCommand,
  type ChangeResult,
  type Effect,
  type UnitContext,
} from "./run-command.ts";

/** Thrown when `insert` hits the unique name or key index; `create` retries once. */
class InsertConflict extends Error {}

type Gathered = Omit<CreateContext, "taken">;

async function insertNew(
  deps: ChangesServiceDeps,
  input: NewChange,
  gathered: Gathered,
  actor: Actor,
): Promise<ChangeResult<Change>> {
  const { value, events } = await transact(deps.db, deps.clock, async (uow: ChangeUnit) => {
    const repo = unitRepo(deps, uow);
    const existing =
      input.key === undefined ? undefined : await repo.byKey(input.projectId, input.key);
    if (existing !== undefined) return ok(existing);
    const taken = await repo.names(input.projectId);
    const id = deps.ids.next("change");
    const decision = decideCreate(input, id, { ...gathered, taken }, factsOf(deps, actor));
    if (!decision.ok) return decision;
    const { change } = decision.value;
    await repo.insert(change, input.key).catch((cause: unknown) => {
      throw new InsertConflict(`change ${change.name} conflicts with a stored change`, { cause });
    });
    await recordSteps(repo, uow, change, decision.value);
    return ok(change);
  });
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
  const newChange = valid.value;
  span.setAttribute("project.id", newChange.projectId);
  const repo = readRepo(deps);
  if (newChange.key !== undefined) {
    const existing = await repo.byKey(newChange.projectId, newChange.key);
    if (existing !== undefined) return ok(existing);
  }
  const followUp =
    newChange.followUpOf === undefined ? undefined : await repo.get(newChange.followUpOf);
  const gathered: Gathered = {
    dependencies: await repo.byIds(newChange.dependsOn),
    ...(followUp && { followUp }),
  };
  const created = await insertOnceRetried(deps, newChange, gathered, actor);
  if (created.ok) span.setAttribute("change.id", created.value.id);
  return created;
}

async function insertOnceRetried(
  deps: ChangesServiceDeps,
  input: NewChange,
  gathered: Gathered,
  actor: Actor,
): Promise<ChangeResult<Change>> {
  try {
    return await insertNew(deps, input, gathered, actor);
  } catch (error) {
    if (!(error instanceof InsertConflict)) throw error;
    // Names are read inside the unit, so this only guards against an outside writer.
    return insertNew(deps, input, gathered, actor);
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

export const appendContext = (
  deps: ChangesServiceDeps,
  span: Span,
  id: ChangeId,
  note: string,
  actor: Actor,
) => simple(deps, span, id, actor, (c, { f }) => fromDecision(decideAppendContext(c, note, f)));

export const pause = (deps: ChangesServiceDeps, span: Span, id: ChangeId, actor: Actor) =>
  simple(deps, span, id, actor, (c, { f }) => fromDecision(decidePause(c, f)));

export const resume = (deps: ChangesServiceDeps, span: Span, id: ChangeId, actor: Actor) =>
  simple(deps, span, id, actor, (c, { f }) => fromDecision(decideResume(c, f)));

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

export async function abandon(deps: ChangesServiceDeps, span: Span, id: ChangeId, actor: Actor) {
  const ran = await runCommand(deps, span, id, {
    actor,
    gather: noFacts,
    decide: (c, _facts, { f }) => fromDecision(decideAbandon(c, f)),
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
  const session = mainSessionOf(read);
  if (session === undefined) {
    return err(domainError("no-main-session", "the change has no main session"));
  }
  const interrupted = await deps.sessions.interrupt(session);
  if (!interrupted.ok) {
    logPortFailure(deps, "MainSessions.interrupt", read, interrupted.error.code);
    return err(domainError("session-unavailable", "the main session is unavailable"));
  }
  return simple(deps, span, id, actor, (c, { f }) => fromDecision(decideInterrupt(c, f)));
}
