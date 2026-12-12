import {
  domainError,
  err,
  ok,
  type DomainError,
  type DomainEvent,
  type EventId,
  type EventOf,
  type EventPayloads,
  type EventType,
  type Result,
} from "@livespec/contracts";
import type { Actor, Change, ChangeErrorCode, ChangeState, TimelineStep } from "./change.ts";

/** Time, ids and actor reach the domain as values. */
export type Facts = Readonly<{ now: Date; eventId: () => EventId; actor: Actor }>;

export type NewStep = Omit<TimelineStep, "seq">;

export type Outcome = Readonly<{
  change: Change;
  steps: readonly NewStep[];
  events: readonly DomainEvent[];
}>;

export type Decision = Result<Outcome, DomainError<ChangeErrorCode>>;

export type Refusal<C extends ChangeErrorCode = ChangeErrorCode> = Result<never, DomainError<C>>;

export const refuse = <C extends ChangeErrorCode>(
  code: C,
  message: string,
  details?: Record<string, unknown>,
): Refusal<C> => err(domainError(code, message, details));

export const noop = (change: Change): Decision => ok({ change, steps: [], events: [] });

export function makeEvent<T extends EventType>(
  f: Facts,
  change: Change,
  type: T,
  payload: EventPayloads[T],
): DomainEvent {
  const event: EventOf<T> = {
    id: f.eventId(),
    type,
    occurredAt: f.now,
    projectId: change.projectId,
    payload,
  };
  return event as DomainEvent;
}

export const makeStep = (
  change: Change,
  kind: TimelineStep["kind"],
  f: Facts,
  extra: Partial<Omit<NewStep, "changeId" | "kind" | "at" | "actor">> = {},
): NewStep => ({ changeId: change.id, kind, at: f.now, actor: f.actor, ...extra });

/** The next stored version of a change whose state or fields changed. */
export const advance = (change: Change, patch: Partial<Omit<Change, "version">>): Change => ({
  ...change,
  ...patch,
  version: change.version + 1,
});

type Started = Extract<ChangeState, { stage: "started" }>;

/** The started state, or the refusal for a not-started or closed change. */
export function requireStarted(change: Change): Result<Started, DomainError<ChangeErrorCode>> {
  if (change.state.stage === "started") return ok(change.state);
  return change.state.stage === "closed"
    ? refuse("change-closed", "the change is closed")
    : refuse("not-started", "the change is not started");
}

export const requireOpen = (change: Change): Result<ChangeState, DomainError<ChangeErrorCode>> =>
  change.state.stage === "closed"
    ? refuse("change-closed", "the change is closed")
    : ok(change.state);
