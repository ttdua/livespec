import { ok } from "@livespec/contracts";
import { advance, makeEvent, makeStep, refuse, type Decision, type Facts } from "./decision.ts";
import { checkReviewDecision } from "./review-guard.ts";
import type { Brief, ProposedChange, Shaping, ShapingOutcome } from "./shaping.ts";

/**
 * Indexes of the proposed changes so each comes after those it depends on;
 * ties by index. Members of a cycle (refused at validation) come last, by index.
 */
export function approvalOrder(changes: readonly ProposedChange[]): readonly number[] {
  const deps = changes.map((c) =>
    c.dependsOn.flatMap((d) => ("proposed" in d ? [d.proposed] : [])),
  );
  const done = new Set<number>();
  const order: number[] = [];
  for (;;) {
    const next = changes.findIndex(
      (_, i) =>
        !done.has(i) && (deps[i] ?? []).every((d) => done.has(d) || d < 0 || d >= changes.length),
    );
    if (next === -1) break;
    done.add(next);
    order.push(next);
  }
  changes.forEach((_, i) => {
    if (!done.has(i)) order.push(i);
  });
  return order;
}

/**
 * The approved Shaping with its outcome and `brief`, the one that was approved;
 * `shaping.approved` names the created changes.
 */
export function decideApproved(
  shaping: Shaping,
  brief: Brief,
  outcome: ShapingOutcome,
  f: Facts,
): Decision {
  const guard = checkReviewDecision(shaping, f.actor, "approve");
  if (!guard.ok) return guard;
  if (shaping.state.stage !== "active") return refuse("shaping-closed", "the shaping is closed");
  const next = advance(shaping, f, {
    brief,
    state: {
      stage: "approved",
      activatedAt: shaping.state.activatedAt,
      closedAt: f.now,
      outcome,
    },
  });
  return ok({
    shaping: next,
    steps: [makeStep(next, "approved", f)],
    events: [
      makeEvent(f, next, "shaping.approved", {
        shapingId: next.id,
        changeIds: outcome.created.map((c) => c.id),
      }),
    ],
  });
}
