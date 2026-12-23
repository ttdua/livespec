import type {
  ChangeId,
  DeliverResult,
  InputId,
  ProjectId,
  RoutedDecision,
  SessionId,
} from "@livespec/contracts";

export const INPUT_CLASSES = ["answer", "instruction", "signal", "notice"] as const;
export type InputClass = (typeof INPUT_CLASSES)[number];

export const INPUT_STATES = ["queued", "delivered", "read", "acknowledged"] as const;
export type InputState = (typeof INPUT_STATES)[number];

export type TransitionKind = InputState | "transferred" | "requeued";

export type Input = {
  readonly id: InputId;
  readonly projectId: ProjectId;
  readonly sessionId: SessionId;
  readonly class: InputClass;
  readonly text: string;
  readonly idempotencyKey: string;
  readonly state: InputState;
  readonly position: number;
  readonly enqueuedAt: Date;
  /** The line the agent gave when acknowledging; absent otherwise. */
  readonly ackLine?: string;
};

export type InputTransition = {
  readonly kind: TransitionKind;
  readonly sessionId: SessionId;
  readonly at: Date;
  /** Only on `delivered`. */
  readonly delivery?: DeliverResult;
};

export type NewInput = {
  projectId: ProjectId;
  sessionId: SessionId;
  class: InputClass;
  text: string;
  idempotencyKey: string;
};

export type InputErrorCode =
  | "invalid-input"
  | "input-not-found"
  | "not-an-instruction"
  | "not-delivered"
  | "same-session"
  | "nothing-to-acknowledge";

export const ROUTING_DECISIONS = ["reply", "command", "attach", "shape"] as const;
export type RoutingDecision = (typeof ROUTING_DECISIONS)[number];

type Same<A, B> = [A] extends [B] ? ([B] extends [A] ? true : false) : false;
// Compile-time guard: the inputs vocabulary must match the contracts event vocabulary.
true satisfies Same<RoutingDecision, RoutedDecision>;

export type Routing = {
  readonly decision: RoutingDecision;
  /** Only for `attach`. */
  readonly changeId?: ChangeId;
  /** Only for `attach`. */
  readonly inputId?: InputId;
  /** Issue numbers the message names, for any decision; `[]` is kept apart from none given. */
  readonly issues?: readonly number[];
};

export type RedirectOptions = {
  /** Remove no issue link; the links the redirect leaves behind stay for good. */
  readonly keepLinks?: boolean;
};

export type RoutingRecord = {
  readonly projectId: ProjectId;
  readonly messageId: string;
  readonly routing: Routing;
  readonly reason: string;
  readonly evidence: readonly string[];
  readonly at: Date;
  readonly redirects: readonly (Routing & { readonly at: Date })[];
  readonly current: Routing;
};

export type RoutingErrorCode =
  | "invalid-routing"
  | "already-routed"
  | "routing-not-found"
  | "store-failed";

/** The identity of an Input and the Project it belongs to. */
export type InputRef = { readonly id: InputId; readonly projectId: ProjectId };
