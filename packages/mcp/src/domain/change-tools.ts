import { PHASE_KINDS, type PhaseKind } from "@livespec/contracts";

/** What the main agent's tool rules need to know about the bound change. */
export type ChangeToolState =
  | { readonly stage: "not-started" | "closed" }
  | {
      readonly stage: "started";
      readonly paused: boolean;
      readonly phase: {
        readonly id: string;
        readonly kind: PhaseKind;
        readonly iteration: number;
        readonly gate: "human" | "self" | "escalating";
      };
      readonly gateApproved: boolean;
    };

export const MAIN_AGENT_TOOLS = [
  "write_change_document",
  "edit_spec_delta",
  "write_plan",
  "request_gate",
  "next_phase",
  "return_to_phase",
  "ask_question",
  "reply_to_request",
  "acknowledge_message",
  "report_progress",
  "hand_back_message",
] as const;

export type MainAgentTool = (typeof MAIN_AGENT_TOOLS)[number];

type Rule = Readonly<{
  phaseKinds: readonly PhaseKind[];
  whilePaused: boolean;
  needsGate: boolean;
  needsUnapprovedGate: boolean;
}>;

const DRAFT: Rule = {
  phaseKinds: ["specify"],
  whilePaused: false,
  needsGate: false,
  needsUnapprovedGate: true,
};
const TALK: Rule = {
  phaseKinds: PHASE_KINDS,
  whilePaused: true,
  needsGate: false,
  needsUnapprovedGate: false,
};

const UNPAUSED: Rule = { ...TALK, whilePaused: false };

const RULES: Readonly<Record<MainAgentTool, Rule>> = {
  write_change_document: DRAFT,
  edit_spec_delta: DRAFT,
  write_plan: { ...DRAFT, phaseKinds: ["plan"] },
  request_gate: { ...DRAFT, phaseKinds: ["specify", "plan"], needsGate: true },
  next_phase: UNPAUSED,
  return_to_phase: UNPAUSED,
  ask_question: UNPAUSED,
  reply_to_request: TALK,
  acknowledge_message: TALK,
  report_progress: TALK,
  hand_back_message: TALK,
};

/** Why `tool` may not run on a change in state `s`, the first reason only; `undefined` when it may. */
export function changeToolRefusal(tool: MainAgentTool, s: ChangeToolState): string | undefined {
  if (s.stage !== "started") {
    return s.stage === "closed" ? "the change is closed" : "the change is not started";
  }
  const rule = RULES[tool];
  if (s.paused && !rule.whilePaused) return "the change is paused";
  if (!rule.phaseKinds.includes(s.phase.kind)) {
    return `${tool} is not allowed in a ${s.phase.kind} phase`;
  }
  if (rule.needsGate && s.phase.gate === "self") return "this phase has no gate";
  if (rule.needsUnapprovedGate && s.gateApproved) return "the gate of this iteration is approved";
  return undefined;
}

/** The main agent tools that a change in state `s` allows, sorted by name. */
export function allowedChangeTools(s: ChangeToolState): readonly string[] {
  return MAIN_AGENT_TOOLS.filter((tool) => changeToolRefusal(tool, s) === undefined).toSorted();
}
