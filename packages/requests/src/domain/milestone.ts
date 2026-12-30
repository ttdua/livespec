import { DISCUSSION_KEY_PREFIX, type RequestTrigger } from "./decision.ts";
import { isGateKind, type Request } from "./request.ts";

/** The effort milestone a decision on `r` opens, if any (gate decisions, Stuck/scope answers). */
export function requestTrigger(
  r: Request,
  round: number,
  outcome: "answered" | "changes-requested",
): RequestTrigger | undefined {
  if (isGateKind(r.kind))
    return { kind: "gate", id: `${DISCUSSION_KEY_PREFIX}${r.id}:round:${round}` };
  const isAnswerMilestoneKind = r.kind === "stuck" || r.kind === "scope-decision";
  if (isAnswerMilestoneKind && outcome === "answered")
    return { kind: "answer", id: `${DISCUSSION_KEY_PREFIX}${r.id}:answer` };
  return undefined;
}
