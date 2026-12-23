import { ok, type Async, type ChangeId, type ProjectId, type ShapingId } from "@livespec/contracts";
import type { Routing, RoutingRecord } from "@livespec/inputs";
import { routingAttempt } from "../domain/attempt.ts";
import type { ChatMessage } from "../domain/message.ts";
import { ANSWER_REDIRECT_REASON } from "../domain/texts.ts";
import type { OrchestratorDeps } from "./deps.ts";
import { nextEntry, redirectEntry, type NextEntry } from "./next-entry.ts";
import type { ServiceErrorCode } from "./ports.ts";
import { markRecordRouted } from "./routed-marker.ts";
import { submitToConversation } from "./submit.ts";
import { attachRouting } from "./tools/route-attach.ts";
import type { RouteOutcome } from "./tools/route-outcome.ts";
import { shapeRouting } from "./tools/route-shape.ts";
import { userMessage } from "./tools/user-message.ts";

/** Where the user sends a routed message. A `shape` with a `title` opens a new Shaping. */
export type RedirectTarget =
  | { readonly decision: "reply" }
  | { readonly decision: "attach"; readonly changeId: ChangeId }
  | { readonly decision: "shape"; readonly shapingId: ShapingId }
  | { readonly decision: "shape"; readonly title: string };

const REASON = "redirected by the user";

/** True when the stored routing already amounts to `target`; the decision is compared first. */
async function sameTarget(
  deps: OrchestratorDeps,
  message: ChatMessage,
  current: Routing,
  target: RedirectTarget,
): Promise<boolean> {
  if (current.decision !== target.decision) return false;
  if (target.decision === "attach") {
    return current.decision === "attach" && current.changeId === target.changeId;
  }
  if (target.decision === "shape" && "shapingId" in target) {
    return deps.shapings.holdsMessage(message.projectId, target.shapingId, message.id);
  }
  return true;
}

async function answer(
  deps: OrchestratorDeps,
  message: ChatMessage,
  record: RoutingRecord,
  redirected: boolean,
): Async<RoutingRecord, ServiceErrorCode> {
  let latest = record;
  if (redirected) {
    const stored = await redirectEntry(
      deps,
      message.projectId,
      message.id,
      { decision: "reply" },
      await nextEntry(deps, record.current),
    );
    if (!stored.ok) return stored;
    await markRecordRouted(deps, stored.value);
    latest = stored.value;
  }
  const attempt = routingAttempt(latest);
  // The result is ignored on purpose: the submission below is idempotent by request id.
  await deps.chat.markHandedBack(
    message.projectId,
    message.id,
    attempt,
    deps.clock.now(),
    ANSWER_REDIRECT_REASON,
  );
  await submitToConversation(deps, message, attempt, ANSWER_REDIRECT_REASON);
  return ok(latest);
}

const allChipsWhenNoneNamed = (named: readonly number[] | undefined) =>
  named?.length === 0 ? undefined : named;

function outcomeOf(
  deps: OrchestratorDeps,
  message: ChatMessage,
  target: Exclude<RedirectTarget, { decision: "reply" }>,
  attempt: number,
  next: NextEntry,
): Async<RouteOutcome, ServiceErrorCode> {
  if (target.decision === "attach") {
    return attachRouting(
      deps,
      message,
      { reason: REASON, evidence: [message.text], mode: "redirect", ...next },
      `ref:change/${target.changeId}@1`,
    );
  }
  const key = `redirect:${message.projectId}:${message.id}:${attempt}`;
  const destination =
    "shapingId" in target
      ? { target: `ref:shaping/${target.shapingId}@1` }
      : { title: target.title };
  const issues = allChipsWhenNoneNamed(next.issues);
  return shapeRouting(deps, message, { mode: "redirect", key, issues, ...destination });
}

/**
 * Redirects a routed user message: the new routing is stored as a redirect, which clears a
 * hand-back mark. A target equal to the current routing changes nothing, except an unmarked
 * `reply`, which completes its mark and submission.
 */
export async function redirectMessage(
  deps: OrchestratorDeps,
  projectId: ProjectId,
  messageId: string,
  target: RedirectTarget,
): Async<RoutingRecord, ServiceErrorCode> {
  const found = await userMessage(deps, projectId, messageId);
  if (!found.ok) return found;
  const message = found.value;
  const existing = await deps.routing.get(projectId, messageId);
  if (!existing.ok) return existing; // includes `store-failed`
  const record = existing.value;
  const attempt = routingAttempt(record);
  const handedBack = await deps.chat.isHandedBack(projectId, messageId, attempt);
  const current = record.current.decision;
  if (target.decision === "reply") {
    if (handedBack && current === "reply") return ok(record);
    return answer(deps, message, record, current !== "reply");
  }
  if (!handedBack && (await sameTarget(deps, message, record.current, target))) return ok(record);
  const next = await nextEntry(deps, record.current);
  const routed = await outcomeOf(deps, message, target, attempt, next);
  if (!routed.ok) return routed;
  if ("record" in routed.value) return ok(routed.value.record);
  const redirected = await redirectEntry(deps, projectId, messageId, routed.value.routing, next);
  if (redirected.ok) await markRecordRouted(deps, redirected.value);
  return redirected;
}
