import { ok, type RequestId } from "@livespec/contracts";
import { advance, makeEvent, makeStep, refuse, type Decision, type Facts } from "./decision.ts";
import { checkRecording, checkReviewDecision } from "./review-guard.ts";
import type { Brief, Shaping } from "./shaping.ts";

export function decideSubmitBrief(
  shaping: Shaping,
  brief: Brief,
  requestId: RequestId,
  f: Facts,
): Decision {
  const guard = checkRecording(shaping);
  if (!guard.ok) return guard;
  if (shaping.state.stage !== "active") return refuse("shaping-closed", "the shaping is closed");
  const next = advance(shaping, f, {
    brief,
    state: { ...shaping.state, review: { requestId } },
  });
  return ok({
    shaping: next,
    steps: [makeStep(next, "brief-submitted", f, requestId)],
    events: [
      makeEvent(f, next, "shaping.step-recorded", { shapingId: next.id, step: "brief-submitted" }),
    ],
  });
}

export function decideRequestChanges(shaping: Shaping, note: string, f: Facts): Decision {
  const guard = checkReviewDecision(shaping, f.actor, "request-changes");
  if (!guard.ok) return guard;
  if (note.trim() === "") {
    return refuse("invalid-shaping", "invalid shaping: note: must be a non-empty string", {
      issues: [{ path: "note", message: "must be a non-empty string" }],
    });
  }
  if (shaping.state.stage !== "active") return refuse("shaping-closed", "the shaping is closed");
  const { review: _ended, ...active } = shaping.state;
  const next = advance(shaping, f, { state: active, round: shaping.round + 1 });
  return ok({
    shaping: next,
    // The row belongs to the round that was reviewed.
    steps: [makeStep(shaping, "changes-requested", f, note)],
    events: [
      makeEvent(f, next, "shaping.step-recorded", {
        shapingId: next.id,
        step: "changes-requested",
      }),
    ],
  });
}

export function decideDecline(shaping: Shaping, reason: string, f: Facts): Decision {
  const guard = checkReviewDecision(shaping, f.actor, "decline");
  if (!guard.ok) return guard;
  if (reason.trim() === "") {
    return refuse("invalid-shaping", "invalid shaping: reason: must be a non-empty string", {
      issues: [{ path: "reason", message: "must be a non-empty string" }],
    });
  }
  const { state } = shaping;
  const next = advance(shaping, f, {
    state: {
      stage: "declined",
      ...(state.stage === "active" ? { activatedAt: state.activatedAt } : {}),
      closedAt: f.now,
      reason,
    },
  });
  return ok({
    shaping: next,
    steps: [makeStep(next, "declined", f, reason)],
    events: [makeEvent(f, next, "shaping.declined", { shapingId: next.id })],
  });
}
