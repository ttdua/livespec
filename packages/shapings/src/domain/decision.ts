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
import type { Actor, Shaping, ShapingErrorCode, ShapingStep } from "./shaping.ts";

/** Time, ids and actor reach the domain as values. */
export type Facts = Readonly<{ now: Date; eventId: () => EventId; actor: Actor }>;

export type NewStep = Omit<ShapingStep, "seq" | "shapingId">;

export type Outcome = Readonly<{
  shaping: Shaping;
  steps: readonly NewStep[];
  events: readonly DomainEvent[];
}>;

export type Decision = Result<Outcome, DomainError<ShapingErrorCode>>;

export type Refusal<C extends ShapingErrorCode = ShapingErrorCode> = Result<never, DomainError<C>>;

export const refuse = <C extends ShapingErrorCode>(
  code: C,
  message: string,
  details?: Record<string, unknown>,
): Refusal<C> => err(domainError(code, message, details));

export const noop = (shaping: Shaping): Decision => ok({ shaping, steps: [], events: [] });

export function makeEvent<T extends EventType>(
  f: Facts,
  shaping: Shaping,
  type: T,
  payload: EventPayloads[T],
): EventOf<T> {
  return { id: f.eventId(), type, occurredAt: f.now, projectId: shaping.projectId, payload };
}

export const makeStep = (
  shaping: Shaping,
  kind: ShapingStep["kind"],
  f: Facts,
  detail?: string,
): NewStep => ({
  kind,
  at: f.now,
  actor: f.actor,
  round: shaping.round,
  ...(detail === undefined ? {} : { detail }),
});

/** The next stored version of a Shaping whose state or fields changed. */
export const advance = (
  shaping: Shaping,
  f: Facts,
  patch: Partial<Omit<Shaping, "version">>,
): Shaping => ({
  ...shaping,
  ...patch,
  updatedAt: f.now,
  version: shaping.version + 1,
});
