import type { ChangeId, RequestId } from "@livespec/contracts";
import type { DocItem, DurableDocs } from "@livespec/durable-docs";
import type { RequestsService, RequestView } from "@livespec/requests";
import type { ChangeFacts, PlanIssue, UnitsService, UnitsView } from "@livespec/units";
import { itemVersion } from "#lib/features/dialogs/domain.ts";
import { requestVersion, runProgress } from "#lib/features/requests/domain.ts";
import { readStable } from "#lib/features/requests/server/stable-read.ts";
import { digestOf } from "#lib/server/digest.ts";
import { planGateView } from "../domain/gate-view.ts";
import type { PlanGateView } from "../domain/types.ts";

export type PlanGateService = Readonly<{
  /** The content of a Plan gate; `undefined` for an unknown request and one of another kind. */
  view(id: RequestId): Promise<PlanGateView | undefined>;
}>;

export type PlanGateDeps = Readonly<{
  requests: Pick<RequestsService, "get">;
  units: Pick<UnitsService, "listUnits" | "exitIssues" | "planReview">;
  phaseOf: ChangeFacts["get"];
  docs: Pick<DurableDocs, "living" | "preview" | "delta">;
  /** The id under which the plan of a change is cited as evidence. */
  planId: (changeId: ChangeId) => string;
}>;

/** The issues of the checks the plan phase names; none outside a plan phase. */
async function issuesOf(deps: PlanGateDeps, changeId: ChangeId): Promise<readonly PlanIssue[]> {
  const phase = (await deps.phaseOf(changeId))?.phase;
  if (phase?.kind !== "plan") return [];
  return deps.units.exitIssues({ changeId, phase, iteration: phase.iteration });
}

const requirementNames = (items: readonly DocItem[]): ReadonlyMap<string, string> =>
  new Map(
    items.flatMap((item) => (item.kind === "requirement" ? [[item.id, item.content.name]] : [])),
  );

/**
 * The units are read first: a base run that ends during the read then leaves the view with the
 * older runs and version, so that it is read again.
 */
async function read(deps: PlanGateDeps, { projectId }: RequestView, changeId: ChangeId) {
  const units: UnitsView = await deps.units.listUnits(changeId);
  const living = await deps.docs.living(projectId);
  const preview = await deps.docs.preview(projectId, changeId);
  return {
    units,
    issues: await issuesOf(deps, changeId),
    reasons: await deps.units.planReview(changeId),
    names: requirementNames([...living, ...preview]),
    hasDelta: (await deps.docs.delta(changeId)).length > 0,
    planId: deps.planId(changeId),
  };
}

async function viewOf(deps: PlanGateDeps, first: RequestView, changeId: ChangeId) {
  let request = first;
  const version = async (): Promise<string> => {
    const found = await deps.requests.get(first.id);
    if (!found.ok) throw new Error(`request ${first.id}: ${found.error.code}`);
    request = found.value;
    return request.contentVersion;
  };
  const { contentVersion, value } = await readStable(version, () => read(deps, first, changeId));
  const shown = requestVersion(request, digestOf, runProgress(value.units));
  return planGateView({ request, ...value }, { version: itemVersion(shown), contentVersion });
}

export const createPlanGate = (deps: PlanGateDeps): PlanGateService => ({
  async view(id) {
    const found = await deps.requests.get(id);
    if (!found.ok) return undefined;
    const { kind, subject } = found.value;
    if (kind !== "plan-gate" || subject.kind !== "change") return undefined;
    return viewOf(deps, found.value, subject.changeId);
  },
});
