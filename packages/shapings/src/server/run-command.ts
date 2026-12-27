import {
  domainError,
  err,
  ok,
  type DomainError,
  type DomainEvent,
  type ProjectId,
  type Result,
  type ShapingId,
  type Span,
} from "@livespec/contracts";
import { publishAfterCommit } from "@livespec/contracts/app";
import { transact, type UnitOfWork } from "@livespec/store";
import { decideActivate } from "../domain/activation.ts";
import type { Outcome } from "../domain/decision.ts";
import type { Facts } from "../domain/decision.ts";
import type { Actor, Shaping, ShapingErrorCode, ShapingStep } from "../domain/shaping.ts";
import type { ShapingsDb } from "../store/schema.ts";
import { factsOf, unitRepo, type ShapingsServiceDeps } from "./deps.ts";
import type { ShapingRepository } from "./ports.ts";

export type ShapingError = DomainError<ShapingErrorCode>;
export type ShapingResult<V> = Result<V, ShapingError>;

/** Thrown inside a unit to roll it back; the command answers with `error`. */
export class Rollback extends Error {
  constructor(readonly error: ShapingError) {
    super(error.message);
  }
}

/** The unit saw a Shaping that moved since the command began; it is re-run. */
class Stale extends Error {}

const MAX_ATTEMPTS = 3;

export type UnitCtx<DB extends ShapingsDb> = Readonly<{
  deps: ShapingsServiceDeps<DB>;
  uow: UnitOfWork<DB, DomainEvent>;
  repo: ShapingRepository;
  f: Facts;
  limit: number;
}>;

export const unitCtxOf = <DB extends ShapingsDb>(
  deps: ShapingsServiceDeps<DB>,
  uow: UnitOfWork<DB, DomainEvent>,
  actor: Actor,
  limit: number,
): UnitCtx<DB> => ({ deps, uow, repo: unitRepo(deps, uow), f: factsOf(deps, actor), limit });

export const notFound = (id: ShapingId): Result<never, DomainError<"shaping-not-found">> =>
  err(domainError("shaping-not-found", "the shaping was not found", { shapingId: id }));

/** What a command decided and the writes it adds to the Shaping row and its rows. */
export type Prepared = Readonly<{
  outcome: Outcome;
  write?: (repo: ShapingRepository) => Promise<void>;
  /** The Shaping ends: queued Shapings take the places it frees. */
  frees?: boolean;
}>;

type Touched = { events: DomainEvent[]; projects: Set<ProjectId> };

async function appendSteps(
  repo: ShapingRepository,
  shaping: Shaping,
  steps: readonly Omit<ShapingStep, "seq" | "shapingId">[],
): Promise<void> {
  if (steps.length === 0) return;
  const last = (await repo.timeline(shaping.id)).at(-1)?.seq ?? 0;
  await repo.appendSteps(steps.map((s, i) => ({ ...s, shapingId: shaping.id, seq: last + 1 + i })));
}

/**
 * Recounts inside the unit and activates queued Shapings oldest first while a place is free.
 * Returns the events and the projects touched; the caller bumps their versions last.
 */
export async function activateInUnit(
  repo: ShapingRepository,
  limit: number,
  f: Facts,
): Promise<Touched> {
  const out: Touched = { events: [], projects: new Set() };
  const free = limit - (await repo.countActive());
  if (free <= 0) return out;
  const application: Facts = { ...f, actor: "application" };
  for (const queued of await repo.queuedOldestFirst(free)) {
    const decision = decideActivate(queued, application);
    if (!decision.ok) throw new Rollback(decision.error);
    const { shaping, steps, events } = decision.value;
    if (!(await repo.save(shaping, queued.version))) throw new Stale();
    await appendSteps(repo, shaping, steps);
    out.events.push(...events);
    out.projects.add(shaping.projectId);
  }
  return out;
}

/** Bumps each project once; always the last write of a unit. */
export async function bumpAll(repo: ShapingRepository, projects: ReadonlySet<ProjectId>) {
  for (const projectId of projects) await repo.bumpVersion(projectId);
}

/** Saves the decision, appends its rows, records its events, activates, then bumps versions. */
async function commit<DB extends ShapingsDb>(
  ctx: UnitCtx<DB>,
  before: Shaping,
  prepared: Prepared,
): Promise<void> {
  const { outcome, write, frees } = prepared;
  const { shaping, steps, events } = outcome;
  if (shaping.version !== before.version && !(await ctx.repo.save(shaping, before.version))) {
    throw new Stale();
  }
  await write?.(ctx.repo);
  await appendSteps(ctx.repo, shaping, steps);
  for (const event of events) ctx.uow.recordEvent(event);
  const projects = new Set<ProjectId>();
  if (steps.length > 0) projects.add(shaping.projectId);
  if (frees === true) {
    const activated = await activateInUnit(ctx.repo, ctx.limit, ctx.f);
    for (const event of activated.events) ctx.uow.recordEvent(event);
    for (const p of activated.projects) projects.add(p);
  }
  await bumpAll(ctx.repo, projects);
}

type Attempt<V> =
  Readonly<{ kind: "stale" }> | Readonly<{ kind: "done"; result: ShapingResult<V> }>;

/** Runs `work` in one unit, publishes its events after commit, answers a `Rollback` as a refusal. */
export async function runUnit<DB extends ShapingsDb, V>(
  deps: ShapingsServiceDeps<DB>,
  actor: Actor,
  work: (ctx: UnitCtx<DB>) => Promise<Attempt<V>>,
): Promise<Attempt<V>> {
  const limit = await deps.limit.max();
  try {
    const { value, events } = await transact(
      deps.db,
      deps.clock,
      async (uow: UnitOfWork<DB, DomainEvent>) => work(unitCtxOf(deps, uow, actor, limit)),
    );
    await publishAfterCommit(deps.bus, events, deps.logger);
    return value;
  } catch (error) {
    if (error instanceof Rollback) return { kind: "done", result: err(error.error) };
    if (error instanceof Stale) return { kind: "stale" };
    throw error;
  }
}

type Prepare<DB extends ShapingsDb> = (
  ctx: UnitCtx<DB>,
  before: Shaping,
) => Promise<ShapingResult<Prepared>>;

/**
 * One command over one Shaping inside the unit of `ctx`: load, prepare, commit.
 * Throws `Rollback` when `prepare` refuses, because it may already have written.
 */
export async function commandInUnit<DB extends ShapingsDb>(
  ctx: UnitCtx<DB>,
  span: Span,
  id: ShapingId,
  prepare: Prepare<DB>,
): Promise<ShapingResult<Shaping>> {
  const before = await ctx.repo.get(id);
  if (before === undefined) return notFound(id);
  span.setAttribute("project.id", before.projectId);
  const prepared = await prepare(ctx, before);
  if (!prepared.ok) throw new Rollback(prepared.error);
  await commit(ctx, before, prepared.value);
  return ok(prepared.value.outcome.shaping);
}

/** One command over one Shaping in its own unit; re-run when stale. */
export async function runCommand<DB extends ShapingsDb>(
  deps: ShapingsServiceDeps<DB>,
  span: Span,
  id: ShapingId,
  actor: Actor,
  prepare: Prepare<DB>,
): Promise<ShapingResult<Shaping>> {
  for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt++) {
    const ran = await runUnit<DB, Shaping>(deps, actor, async (ctx) => ({
      kind: "done",
      result: await commandInUnit(ctx, span, id, prepare),
    }));
    if (ran.kind === "done") return ran.result;
  }
  throw new Error(`shaping ${id} kept changing`);
}
