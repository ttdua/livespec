import type { Change, ChangeRepository, Flow, PackFlows, PhaseExitCheck } from "@livespec/changes";
import type { ChangeId, DocId } from "@livespec/contracts";
import type { DeltaOp, DocItem, DurableDocs, ItemByKind } from "@livespec/durable-docs";
import type { PackRepository } from "@livespec/packs";
import type { RequestQueries } from "@livespec/requests";
import type {
  ChangeFacts,
  ChangeSpec,
  PlanGates,
  PlanLimits,
  UnitReviews,
  UnitsService,
} from "@livespec/units";

type ChangeReads = Pick<ChangeRepository, "get">;
type ChangeInfo = NonNullable<Awaited<ReturnType<ChangeFacts["get"]>>>;
type SpecFacts = Awaited<ReturnType<ChangeSpec["of"]>>;

const DEFAULT_FIX_ROUNDS = 5;
const DEFAULT_MAX_UNITS = 8;
const DEFAULT_MAX_CAPABILITIES = 3;

/** Whether the change's current phase comes after the flow's first `plan` phase. */
function isPastPlan(flow: Flow | undefined, phaseId: string): boolean {
  if (flow === undefined) return false;
  const plan = flow.phases.findIndex((p) => p.kind === "plan");
  const current = flow.phases.findIndex((p) => p.id === phaseId);
  return plan !== -1 && current > plan;
}

async function infoOf(change: Change, flows: Pick<PackFlows, "flow">): Promise<ChangeInfo> {
  const base = { projectId: change.projectId, name: change.name };
  const state = change.state;
  if (state.stage === "not-started") {
    return { ...base, stage: "not-started", paused: false, pastPlan: false };
  }
  if (state.stage === "closed") return { ...base, stage: "closed", paused: false, pastPlan: false };
  const { phaseId, kind, iteration } = state.phase;
  const flow = await flows.flow(state.pin.versionId);
  return {
    ...base,
    stage: "started",
    paused: state.paused,
    phase: { id: phaseId, kind, iteration },
    pastPlan: isPastPlan(flow, phaseId),
    pinVersionId: state.pin.versionId,
  };
}

/** The change from its repository; phase position and `pastPlan` from its pinned flow. */
export function changeFactsOf(changes: ChangeReads, flows: Pick<PackFlows, "flow">): ChangeFacts {
  return {
    get: async (changeId) => {
      const change = await changes.get(changeId);
      return change === undefined ? undefined : infoOf(change, flows);
    },
  };
}

const pinOf = (change: Change | undefined): string | undefined =>
  change?.state.stage === "started" ? change.state.pin.versionId : undefined;

/** `loops.fix_rounds` and `limits.*` of the pinned pack version, with the defaults when absent. */
export function planLimitsOf(
  changes: ChangeReads,
  packs: Pick<PackRepository, "version">,
): PlanLimits {
  return {
    of: async (changeId) => {
      const versionId = pinOf(await changes.get(changeId));
      const manifest =
        versionId === undefined ? undefined : (await packs.version(versionId))?.manifest;
      return {
        fixRounds: manifest?.loops["fix_rounds"] ?? DEFAULT_FIX_ROUNDS,
        maxUnits: manifest?.limits["max_units"] ?? DEFAULT_MAX_UNITS,
        maxCapabilities: manifest?.limits["max_capabilities"] ?? DEFAULT_MAX_CAPABILITIES,
      };
    },
  };
}

type Requirement = ItemByKind["requirement"];

const isRequirement = (item: DocItem): item is Requirement => item.kind === "requirement";

const scenarioNames = (r: Requirement): readonly string[] => r.content.scenarios.map((s) => s.name);

/** Capabilities a delta touches: capability ops and the capabilities of requirement ops. */
function touchedCapabilities(
  ops: readonly DeltaOp[],
  requirements: ReadonlyMap<DocId, Requirement>,
): number {
  const ids = new Set<DocId>();
  for (const op of ops) {
    if (op.kind === "capability") ids.add(op.itemId);
    if (op.kind !== "requirement") continue;
    const capabilityId =
      op.content?.capabilityId ?? requirements.get(op.itemId)?.content.capabilityId;
    if (capabilityId !== undefined) ids.add(capabilityId);
  }
  return ids.size;
}

const NO_SPEC: SpecFacts = { hasDelta: false, known: new Map(), delta: [], capabilities: 0 };

/** Requirements of the living docs and of the docs with the change's delta applied. */
async function specFacts(
  docs: Pick<DurableDocs, "delta" | "living" | "preview">,
  change: Change,
): Promise<SpecFacts> {
  const ops = await docs.delta(change.id);
  const living = (await docs.living(change.projectId)).filter(isRequirement);
  const preview = (await docs.preview(change.projectId, change.id)).filter(isRequirement);
  const known = new Map<DocId, readonly string[]>();
  for (const r of [...living, ...preview]) known.set(r.id, scenarioNames(r));
  const byId = new Map<DocId, Requirement>([...living, ...preview].map((r) => [r.id, r]));
  const changed = new Set(
    ops.filter((o) => o.kind === "requirement" && o.op !== "remove").map((o) => o.itemId),
  );
  const delta = preview
    .filter((r) => changed.has(r.id))
    .map((r) => ({
      requirementId: r.id,
      name: r.content.name,
      capabilityId: r.content.capabilityId,
      scenarios: scenarioNames(r),
    }));
  return { hasDelta: ops.length > 0, known, delta, capabilities: touchedCapabilities(ops, byId) };
}

/** The change's spec through durable docs; an unknown change has none. */
export function changeSpecOf(
  changes: ChangeReads,
  docs: Pick<DurableDocs, "delta" | "living" | "preview">,
): ChangeSpec {
  return {
    of: async (changeId: ChangeId) => {
      const change = await changes.get(changeId);
      return change === undefined ? NO_SPEC : specFacts(docs, change);
    },
  };
}

export function planGatesOf(queries: Pick<RequestQueries, "gateApproved">): PlanGates {
  return {
    approved: (changeId, phaseId, iteration) => queries.gateApproved(changeId, phaseId, iteration),
  };
}

/** Until review findings are bound (#25): no unit has a review. */
export const noUnitReviews: UnitReviews = { ofChange: async () => new Map() };

/** The units service's exit issues as a phase exit check of the changes service. */
export function unitsExitCheckOf(units: Pick<UnitsService, "exitIssues">): PhaseExitCheck {
  return {
    issues: ({ change, phase, iteration }) =>
      units.exitIssues({
        changeId: change.id,
        phase: { id: phase.id, kind: phase.kind, checks: phase.checks },
        iteration,
      }),
  };
}
