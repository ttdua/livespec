import { domainError, err, ok, type ChangeId } from "@livespec/contracts";
import type { Change, ChangeState, ExitIssue, Flow, FlowPhase } from "../domain/change.ts";
import { isWaitIn, unmergedOf } from "../domain/dependencies.ts";
import type { ExitFacts } from "../domain/exit-issues.ts";
import { readRepo, type ChangesServiceDeps } from "./deps.ts";
import type { ChangeRepository, ProjectRuleValues } from "./ports.ts";
import type { ChangeResult } from "./run-command.ts";

export const NO_FLOW: Flow = { phases: [], changeIterations: 0 };

type Started = Extract<ChangeState, { stage: "started" }>;

export type PhaseFacts = Readonly<{
  flow: Flow;
  exit: ExitFacts;
  /** The plan's revision before the exit checks ran; absent without a plan. */
  planRevision: number | undefined;
}>;

/** Facts of a change that is not started: every decision refuses it before reading them. */
const IDLE: PhaseFacts = {
  flow: NO_FLOW,
  planRevision: undefined,
  exit: {
    hasDelta: false,
    gateApproved: false,
    escalated: false,
    planGate: "always",
    dependencyBlock: "start",
    unmerged: [],
    checkIssues: [],
    waitRecorded: false,
    isPlanRevised: false,
  },
};

/** The flow of the version the change pinned at Start. */
export async function pinnedFlow(
  deps: ChangesServiceDeps,
  versionId: string,
): Promise<ChangeResult<Flow>> {
  const flow = await deps.flows.flow(versionId);
  return flow === undefined
    ? err(domainError("pack-not-installed", `pack version ${versionId} is not installed`))
    : ok(flow);
}

export async function projectRules(
  deps: ChangesServiceDeps,
  change: Change,
): Promise<ChangeResult<ProjectRuleValues>> {
  const rules = await deps.projects.rules(change.projectId);
  return rules === undefined
    ? err(domainError("project-not-found", `project ${change.projectId} not found`))
    : ok(rules);
}

/** Dependencies of the change that are not merged (unknown and abandoned ones included). */
export async function unmergedDependencies(
  repo: ChangeRepository,
  change: Change,
): Promise<readonly ChangeId[]> {
  return unmergedOf(change, await repo.byIds(change.dependsOn));
}

async function checkIssues(
  deps: ChangesServiceDeps,
  change: Change,
  phase: FlowPhase | undefined,
  iteration: number,
): Promise<readonly ExitIssue[]> {
  if (phase === undefined) return [];
  const all = await Promise.all(deps.exitChecks.map((c) => c.issues({ change, phase, iteration })));
  return all.flat();
}

async function waitRecorded(deps: ChangesServiceDeps, change: Change, state: Started) {
  const steps = await readRepo(deps).timeline(change.id);
  return steps.some((step) => isWaitIn(step, state.phase));
}

async function exitFacts(
  deps: ChangesServiceDeps,
  change: Change,
  state: Started,
  flow: Flow,
  rules: ProjectRuleValues,
): Promise<ExitFacts> {
  const { phaseId, iteration } = state.phase;
  const phase = flow.phases.find((p) => p.id === phaseId);
  return {
    hasDelta: await deps.deltas.has(change.id),
    gateApproved: await deps.gates.approved(change.id, phaseId, iteration),
    escalated: await deps.gates.escalated(change.id, phaseId, iteration),
    planGate: rules.planGate,
    dependencyBlock: rules.dependencyBlock,
    unmerged: await unmergedDependencies(readRepo(deps), change),
    checkIssues: await checkIssues(deps, change, phase, iteration),
    waitRecorded: await waitRecorded(deps, change, state),
    isPlanRevised: false,
  };
}

/**
 * Every fact the exit conditions of the change's current phase need, read through the ports
 * and the outer store; call it outside any unit.
 */
export async function gatherExitFacts(
  deps: ChangesServiceDeps,
  change: Change,
): Promise<ChangeResult<PhaseFacts>> {
  const state = change.state;
  if (state.stage !== "started") return ok(IDLE);
  const flow = await pinnedFlow(deps, state.pin.versionId);
  if (!flow.ok) return flow;
  const rules = await projectRules(deps, change);
  if (!rules.ok) return rules;
  const planRevision = await deps.plans.current(change.id);
  return ok({
    flow: flow.value,
    planRevision,
    exit: await exitFacts(deps, change, state, flow.value, rules.value),
  });
}
