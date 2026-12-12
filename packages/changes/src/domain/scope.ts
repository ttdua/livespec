import type { Change, Flow, RequestClass, ScopeOutcome, ScopeState } from "./change.ts";

const OUTCOMES: Record<ScopeState, Record<RequestClass, ScopeOutcome>> = {
  "before-define-approved": {
    defect: "amend",
    clarification: "amend",
    correction: "amend",
    enhancement: "amend",
  },
  "define-approved": {
    defect: "amend",
    clarification: "amend",
    correction: "amend-back-to-define",
    enhancement: "new-change",
  },
  "plan-approved": {
    defect: "amend",
    clarification: "amend",
    correction: "ask",
    enhancement: "new-change",
  },
  closed: {
    defect: "new-change",
    clarification: "new-change",
    correction: "new-change",
    enhancement: "new-change",
  },
};

export const decideScope = (state: ScopeState, cls: RequestClass): ScopeOutcome =>
  OUTCOMES[state][cls];

type Position = Readonly<{ kind: string; index?: number }>;

const stateOf = (pos: Position, flow: Flow | undefined): ScopeState => {
  if (flow && pos.index !== undefined && pos.index >= 0) {
    const firstSpecify = flow.phases.findIndex((p) => p.kind === "specify");
    const firstPlan = flow.phases.findIndex((p) => p.kind === "plan");
    if (firstPlan !== -1 && pos.index > firstPlan) return "plan-approved";
    if (firstSpecify === -1 || pos.index > firstSpecify) return "define-approved";
    return "before-define-approved";
  }
  if (pos.kind === "specify") return "before-define-approved";
  return pos.kind === "plan" ? "define-approved" : "plan-approved";
};

/** Derived from the current phase position, so a return resets it. */
export function scopeState(change: Change, flow?: Flow): ScopeState {
  const state = change.state;
  if (state.stage === "not-started") return "before-define-approved";
  if (state.stage === "closed") return "closed";
  const index = flow?.phases.findIndex((p) => p.id === state.phase.phaseId);
  return stateOf({ kind: state.phase.kind, ...(index !== undefined && { index }) }, flow);
}
