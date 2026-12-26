import { ok, type Async, type CapabilityTag } from "@livespec/contracts";
import type { RoutingRecord } from "@livespec/inputs";
import { routingAttempt } from "../domain/attempt.ts";
import type { RedirectTarget } from "../domain/clarification.ts";
import type { ChatMessage } from "../domain/message.ts";
import type { OrchestratorDeps } from "./deps.ts";
import { nextEntry, redirectEntry, type NextEntry } from "./next-entry.ts";
import type { ServiceErrorCode } from "./ports.ts";
import { markRecordRouted } from "./routed-marker.ts";
import { shortHash } from "./short-hash.ts";
import { submitAnswer } from "./submit.ts";
import { attachRouting } from "./tools/route-attach.ts";
import type { RouteOutcome } from "./tools/route-outcome.ts";
import { shapeRouting } from "./tools/route-shape.ts";
import type { Settler } from "../domain/clarification.ts";

const REASON = "redirected by the user";

/** What a typed answer adds to its target; neither is kept for completing an interrupted one. */
export type RedirectExtras = Readonly<{
  tags?: readonly CapabilityTag[] | undefined;
  /** Replaces the named issues of the current routing. */
  issues?: readonly number[] | undefined;
}>;

/** For the user an empty list of named issues is no list; the orchestrator's sets every issue aside. */
const sourceIssues = (named: readonly number[] | undefined, by: Settler) =>
  by === "user" && named?.length === 0 ? undefined : named;

/** The same for a replay with that title, and another one for any other title. */
const newShapingKey = (message: ChatMessage, attempt: number, title: string): string =>
  `redirect:${message.projectId}:${message.id}:${attempt}:${shortHash(title)}`;

function outcomeOf(
  deps: OrchestratorDeps,
  message: ChatMessage,
  target: Exclude<RedirectTarget, { decision: "reply" }>,
  attempt: number,
  next: NextEntry,
  tags: readonly CapabilityTag[] | undefined,
  by: Settler,
): Async<RouteOutcome, ServiceErrorCode> {
  if (target.decision === "attach") {
    return attachRouting(
      deps,
      message,
      { reason: REASON, evidence: [message.text], mode: "redirect", ...next },
      `ref:change/${target.changeId}@1`,
    );
  }
  const destination =
    "shapingId" in target
      ? { target: `ref:shaping/${target.shapingId}@1` }
      : { title: target.title, key: newShapingKey(message, attempt, target.title) };
  const issues = sourceIssues(next.issues, by);
  return shapeRouting(deps, message, { mode: "redirect", issues, tags, ...destination });
}

/**
 * Sends a routed message to `target` and stores that as a redirect, whatever its current routing.
 * A `reply` by the user is also submitted for an answer; one by the orchestrator is not, because
 * its running turn answers it. A replay after a stop forwards nothing twice.
 */
export async function applyRedirect(
  deps: OrchestratorDeps,
  message: ChatMessage,
  record: RoutingRecord,
  target: RedirectTarget,
  by: Settler,
  extras: RedirectExtras = {},
): Async<RoutingRecord, ServiceErrorCode> {
  const next = await nextEntry(deps, record.current, extras.issues);
  let routing: object = { decision: "reply" };
  if (target.decision !== "reply") {
    const routed = await outcomeOf(
      deps,
      message,
      target,
      routingAttempt(record),
      next,
      extras.tags,
      by,
    );
    if (!routed.ok) return routed;
    if ("record" in routed.value) return ok(routed.value.record);
    routing = routed.value.routing;
  }
  const stored = await redirectEntry(deps, message.projectId, message.id, routing, next);
  if (!stored.ok) return stored;
  await markRecordRouted(deps, stored.value);
  return target.decision === "reply" && by === "user"
    ? submitAnswer(deps, message, stored.value)
    : stored;
}
