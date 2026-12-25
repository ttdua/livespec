import {
  type ChangeId,
  type DomainError,
  type DomainEvent,
  type ProjectId,
  type Result,
} from "@livespec/contracts";
import { publishAfterCommit } from "@livespec/contracts/app";
import type { NewEffect } from "@livespec/store";
import { unitRepo, type ReviewsServiceDeps, type ReviewsUnit } from "./deps.ts";
import type { ReviewRepository, ReviewRequestOpener } from "./ports.ts";

/** A write that reloads stale state is prepared and tried again, at most this many times. */
export const MAX_ATTEMPTS = 3;

/** A change whose review version a write raises. */
export type Touch = { readonly changeId: ChangeId; readonly projectId: ProjectId };

/** What a unit wrote: the answer, the changes it touched, its own events and outbox effects. */
export type Written<V> = {
  readonly value: V;
  readonly touched: readonly Touch[];
  readonly events?: readonly DomainEvent[];
  readonly effects?: readonly NewEffect[];
};

/** `"stale"` when state read before the unit no longer holds inside it. */
export type Attempt<V, C extends string> = Result<Written<V>, DomainError<C>> | "stale";

/**
 * Decides and saves inside one unit, on state reloaded through `repo`. It opens or withdraws
 * requests through `open` only, and only once every check has passed: a returned refusal still
 * commits.
 */
export type Work<V, C extends string> = (
  repo: ReviewRepository,
  open: ReviewRequestOpener,
) => Promise<Attempt<V, C>>;

function reviewsChanged(deps: ReviewsServiceDeps, touch: Touch, version: number): DomainEvent {
  return {
    id: deps.ids.next("event"),
    type: "reviews.changed",
    occurredAt: deps.clock.now(),
    projectId: touch.projectId,
    payload: { changeId: touch.changeId, version },
  };
}

/**
 * Enqueues the write's effects and records its events, then raises the version of every
 * touched change once.
 */
async function recordWrite<V>(
  deps: ReviewsServiceDeps,
  repo: ReviewRepository,
  uow: ReviewsUnit,
  written: Written<V>,
): Promise<void> {
  for (const effect of written.effects ?? []) await uow.enqueueEffect(effect);
  for (const event of written.events ?? []) uow.recordEvent(event);
  const seen = new Set<ChangeId>();
  for (const touch of written.touched) {
    if (seen.has(touch.changeId)) continue;
    seen.add(touch.changeId);
    uow.recordEvent(reviewsChanged(deps, touch, await repo.bumpVersion(touch.changeId)));
  }
}

/**
 * Prepares outside any unit (store reads and port facts), then decides and saves in one unit
 * and publishes after commit. A stale attempt is prepared again.
 */
export async function runWrite<V, C extends string>(
  deps: ReviewsServiceDeps,
  what: string,
  prepare: () => Promise<Result<Work<V, C>, DomainError<C>>>,
): Promise<Result<V, DomainError<C>>> {
  for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt++) {
    const prepared = await prepare();
    if (!prepared.ok) return prepared;
    const work = prepared.value;
    const { value, events } = await deps.reviewRequests.transact(
      async (uow, open): Promise<Result<V, DomainError<C>> | "stale"> => {
        const repo = unitRepo(deps, uow);
        const done = await work(repo, open);
        if (done === "stale" || !done.ok) return done;
        await recordWrite(deps, repo, uow, done.value);
        return { ok: true, value: done.value.value };
      },
    );
    if (value === "stale") continue;
    await publishAfterCommit(deps.bus, events, deps.logger);
    return value;
  }
  throw new Error(`${what} kept changing`);
}

/** Timestamp stamped on verdicts, rebuttals and dispositions. */
export const nowIso = (deps: ReviewsServiceDeps): string => deps.clock.now().toISOString();

export const errorNameOf = (error: unknown): string =>
  error instanceof Error ? error.constructor.name : typeof error;
