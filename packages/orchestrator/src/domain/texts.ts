/** Texts written by the application. They carry ids, kinds and reasons only, never user text. */

export type ModelUnavailableReason = "not-in-pool" | "unknown-provider" | "no-credential";

export type RelayKind =
  | "request-opened"
  | "change-merged"
  | "change-abandoned"
  | "report-ready"
  | "report-blocked"
  | "report-failed";

export type RelayFacts = Readonly<{
  kind: RelayKind;
  changeId?: string | undefined;
  shapingId?: string | undefined;
  requestId?: string | undefined;
  /** The request kind of a `request-opened` relay, such as `question`. */
  requestKind?: string | undefined;
  reportId?: string | undefined;
}>;

export function relayText(facts: RelayFacts): string {
  const ids = [
    facts.changeId === undefined ? undefined : `change ${facts.changeId}`,
    facts.shapingId === undefined ? undefined : `shaping ${facts.shapingId}`,
    facts.requestId === undefined
      ? undefined
      : `request ${facts.requestId}${facts.requestKind === undefined ? "" : ` (${facts.requestKind})`}`,
    facts.reportId === undefined ? undefined : `report ${facts.reportId}`,
  ].filter((part) => part !== undefined);
  return `Relay ${facts.kind}${ids.length === 0 ? "" : `: ${ids.join(", ")}`}.`;
}

/** A notice: the event it reports, by id and type, and the ids it names (never text). */
export type NoticeFacts = Readonly<{
  eventId: string;
  type: string;
  ids: Readonly<Record<string, string>>;
}>;

export function noticeText(type: string, ids: Readonly<Record<string, string>>): string {
  const parts = Object.entries(ids).map(([name, id]) => `${name} ${id}`);
  return `Notice ${type}${parts.length === 0 ? "" : `: ${parts.join(", ")}`}.`;
}

const UNAVAILABLE: Readonly<Record<ModelUnavailableReason, string>> = {
  "not-in-pool": "its model is not in the model pool",
  "unknown-provider": "its model provider is unknown",
  "no-credential": "its model provider has no credential",
};

export function unavailableText(reason: ModelUnavailableReason): string {
  return `The orchestrator is unavailable: ${UNAVAILABLE[reason]}. Your messages are kept and handled once it is available.`;
}

/**
 * Idempotency key of the failure message of the run that dropped these messages, from the oldest
 * unrouted one: app-store ids are stable across a recreated pi file, so no epoch is needed.
 */
export const runFailedKey = (projectId: string, oldestMessageId: string): string =>
  `run-failed:${projectId}:${oldestMessageId}`;

export const runFailedText = "The orchestrator run failed. Your messages were answered without it.";

/** Routing reason of a message a run answered without routing it. */
export const NOT_ROUTED_REASON = "not routed by the orchestrator";

/** Routing reason of a message whose run failed. */
export const RUN_FAILED_REASON = "orchestrator run failed";

/** The continuation that asks the model, once per run, to route or ask about the messages it left unrouted. */
export function routeNudgeText(messageIds: readonly string[]): string {
  return messageIds
    .map((id) => `Route message ${id} with route_message, or ask with ask_clarification.`)
    .join(" ");
}

/** Hand-back reason of a message the user redirected to an answer. */
export const ANSWER_REDIRECT_REASON = "The user asked for an answer, not a routing.";
