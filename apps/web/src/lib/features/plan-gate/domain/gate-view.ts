import type { PlanIssue, PlanReason, UnitsView } from "@livespec/units";
import type { RequestView } from "@livespec/requests";
import { attentionOf } from "./attention.ts";
import { coverageView } from "./coverage-view.ts";
import type { PlanGateView } from "./types.ts";
import { unitViews } from "./unit-views.ts";

/** What the view of a gate is built from. */
export type PlanSources = Readonly<{
  request: Pick<RequestView, "id" | "projectId" | "state" | "evidence">;
  units: UnitsView;
  /** The id under which the plan of the change is cited as evidence. */
  planId: string;
  issues: readonly PlanIssue[];
  reasons: readonly PlanReason[];
  /** The name of each requirement by id. */
  names: ReadonlyMap<string, string>;
  hasDelta: boolean;
}>;

/** An answered gate compares with its answer; an open or withdrawn one with the plan it cites. */
function changedSince({ request, units, planId }: PlanSources): PlanGateView["changedSince"] {
  if (request.state.stage === "answered") {
    const isNewer = units.plan !== undefined && units.plan.revisedAt > request.state.answer.at;
    return isNewer ? "answered" : null;
  }
  const moved = request.evidence.some(
    ({ reference, status }) => status !== "current" && reference.id === planId,
  );
  return moved ? "asked" : null;
}

/** The view of a gate over what was read for it at `at`. */
export function planGateView(
  sources: PlanSources,
  at: Readonly<{ version: string; contentVersion: string }>,
): PlanGateView {
  const { request, units, issues, reasons, names, hasDelta } = sources;
  return {
    requestId: request.id,
    projectId: request.projectId,
    ...at,
    changedSince: changedSince(sources),
    closed: request.state.stage !== "open",
    hasDelta,
    ...attentionOf({ issues, reasons, units: units.units, names }),
    units: unitViews(units.units, names),
    ...coverageView(units.coverage, units.units),
  };
}
