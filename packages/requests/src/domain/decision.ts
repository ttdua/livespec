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
import type {
  Request,
  RequestErrorCode,
  RequestRound,
  RequestState,
  ThreadMessage,
} from "./request.ts";

/** How the key of every Input of a request starts. */
export const DISCUSSION_KEY_PREFIX = "request:";

/** Time and ids reach the domain as values. */
export type Facts = Readonly<{ now: Date; eventId: () => EventId }>;

/** The effort milestone an Input opens: a gate decision or a Stuck/scope answer. */
export type RequestTrigger = Readonly<{ kind: "gate" | "answer"; id: string }>;

/** An Input to the asker; the service picks the session. */
export type PlannedInput = Readonly<{
  class: "answer" | "instruction";
  key: string;
  text: string;
  trigger?: RequestTrigger;
}>;

/** The `trigger` field of a planned Input, present only when there is one. */
export const triggerOf = (
  trigger: RequestTrigger | undefined,
): { trigger: RequestTrigger } | Record<string, never> =>
  trigger === undefined ? {} : { trigger };

export type Outcome = Readonly<{
  request: Request;
  /** Rounds to store (insert or replace by round number). */
  rounds: readonly RequestRound[];
  message?: Omit<ThreadMessage, "seq">;
  events: readonly DomainEvent[];
  inputs: readonly PlannedInput[];
  clearDraft: boolean;
}>;

export type Decision = Result<Outcome, DomainError<RequestErrorCode>>;

export const refuse = <C extends RequestErrorCode>(
  code: C,
  message: string,
  details?: Record<string, unknown>,
): Result<never, DomainError<C>> => err(domainError(code, message, details));

export const unchanged = (request: Request): Outcome => ({
  request,
  rounds: [],
  events: [],
  inputs: [],
  clearDraft: false,
});

export function makeEvent<T extends EventType>(
  f: Facts,
  request: Request,
  type: T,
  payload: EventPayloads[T],
): EventOf<T> {
  return { id: f.eventId(), type, occurredAt: f.now, projectId: request.projectId, payload };
}

/** The next stored version of a request whose state or fields changed. */
export const advance = (request: Request, patch: Partial<Omit<Request, "version">>): Request => ({
  ...request,
  ...patch,
  version: request.version + 1,
});

type OpenState = Extract<RequestState, { stage: "open" }>;

/** The open state, or `request-closed` for an answered or withdrawn request. */
export function requireOpen(request: Request): Result<OpenState, DomainError<RequestErrorCode>> {
  return request.state.stage === "open"
    ? ok(request.state)
    : refuse("request-closed", "the request is closed");
}
