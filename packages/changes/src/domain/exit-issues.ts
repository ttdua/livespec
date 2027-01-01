import type { ChangeId } from "@livespec/contracts";
import type { Change, ExitIssue, Flow, FlowPhase } from "./change.ts";

export type ExitFacts = Readonly<{
  hasDelta: boolean;
  gateApproved: boolean;
  escalated: boolean;
  planGate: "always" | "on-escalation";
  dependencyBlock: "start" | "build";
  unmerged: readonly ChangeId[];
  checkIssues: readonly ExitIssue[];
  /** A `dependency-wait` row exists for the current phase iteration. */
  waitRecorded: boolean;
  /** The plan was revised after the other facts were read. */
  isPlanRevised: boolean;
}>;

/** Whether the phase's gate must be approved before the change leaves it. */
export function gateRequired(
  phase: FlowPhase,
  facts: Pick<ExitFacts, "hasDelta" | "escalated" | "planGate">,
): boolean {
  if (phase.kind === "specify" && !facts.hasDelta) return false;
  if (phase.gate === "human") return true;
  if (phase.gate === "self") return false;
  return facts.planGate === "always" || facts.escalated;
}

function gateIssues(phase: FlowPhase, facts: ExitFacts): readonly ExitIssue[] {
  if (!gateRequired(phase, facts) || facts.gateApproved) return [];
  return [
    {
      source: "gate",
      code: "gate-not-approved",
      message: `the ${phase.id} gate is not approved for this iteration`,
      subject: phase.id,
    },
  ];
}

function planIssues(phase: FlowPhase, facts: ExitFacts): readonly ExitIssue[] {
  if (phase.kind !== "plan" || !facts.isPlanRevised) return [];
  return [
    {
      source: "units",
      code: "plan-changed",
      message: "the plan was revised while its exit conditions were checked",
    },
  ];
}

/** Whether the dependency rule applies to a move out of the phase at `index`. */
export function dependencyRuleApplies(
  flow: Flow,
  index: number,
  dependencyBlock: ExitFacts["dependencyBlock"],
  merging: boolean,
): boolean {
  if (dependencyBlock === "start" || merging) return true;
  const firstBuild = flow.phases.findIndex((p) => p.kind === "build");
  return firstBuild !== -1 && index + 1 >= firstBuild;
}

function dependencyIssues(
  flow: Flow,
  index: number,
  facts: ExitFacts,
  merging: boolean,
): readonly ExitIssue[] {
  if (!dependencyRuleApplies(flow, index, facts.dependencyBlock, merging)) return [];
  return facts.unmerged.map((id) => ({
    source: "dependency",
    code: "dependency-not-merged",
    message: `dependency ${id} is not merged`,
    subject: id,
  }));
}

/** Every failing exit condition of the change's current phase, all sources together. */
export function exitIssues(
  change: Change,
  flow: Flow,
  facts: ExitFacts,
  merging = false,
): readonly ExitIssue[] {
  if (change.state.stage !== "started") return [];
  const phaseId = change.state.phase.phaseId;
  const index = flow.phases.findIndex((p) => p.id === phaseId);
  const phase = flow.phases[index];
  if (!phase) return [];
  return [
    ...gateIssues(phase, facts),
    ...facts.checkIssues,
    ...planIssues(phase, facts),
    ...dependencyIssues(flow, index, facts, merging),
  ];
}
