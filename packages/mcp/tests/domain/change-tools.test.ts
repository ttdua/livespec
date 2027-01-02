import { describe, expect, test } from "bun:test";
import { PHASE_KINDS, type PhaseKind } from "@livespec/contracts";
import {
  allowedChangeTools,
  changeToolRefusal,
  MAIN_AGENT_TOOLS,
  type ChangeToolState,
  type MainAgentTool,
} from "../../src/domain/change-tools.ts";

const FREEZABLE: readonly MainAgentTool[] = [
  "write_change_document",
  "edit_spec_delta",
  "write_plan",
  "request_gate",
];
const KINDS_OF: Partial<Record<MainAgentTool, readonly PhaseKind[]>> = {
  write_change_document: ["specify"],
  edit_spec_delta: ["specify"],
  write_plan: ["plan"],
  request_gate: ["specify", "plan"],
};
const WHILE_PAUSED: readonly MainAgentTool[] = [
  "reply_to_request",
  "acknowledge_message",
  "report_progress",
  "hand_back_message",
];

type Started = Extract<ChangeToolState, { stage: "started" }>;

const startedStates: Started[] = PHASE_KINDS.flatMap((kind: PhaseKind) =>
  [false, true].flatMap((paused) =>
    [false, true].flatMap((gateApproved) =>
      (["human", "self", "escalating"] as const).map((gate): Started => ({
        stage: "started",
        paused,
        phase: { id: kind, kind, iteration: 1, gate },
        gateApproved,
      })),
    ),
  ),
);

const STATES: ChangeToolState[] = [{ stage: "not-started" }, { stage: "closed" }, ...startedStates];

function expected(tool: MainAgentTool, s: ChangeToolState): string | undefined {
  if (s.stage !== "started") {
    return s.stage === "closed" ? "the change is closed" : "the change is not started";
  }
  if (s.paused && !WHILE_PAUSED.includes(tool)) return "the change is paused";
  if (!FREEZABLE.includes(tool)) return undefined;
  if (KINDS_OF[tool]?.includes(s.phase.kind) !== true) {
    return `${tool} is not allowed in a ${s.phase.kind} phase`;
  }
  if (tool === "request_gate" && s.phase.gate === "self") return "this phase has no gate";
  return s.gateApproved ? "the gate of this iteration is approved" : undefined;
}

const specifying = (
  over: { paused?: boolean; gate?: Started["phase"]["gate"]; gateApproved?: boolean } = {},
): Started => ({
  stage: "started",
  paused: over.paused ?? false,
  phase: { id: "define", kind: "specify", iteration: 1, gate: over.gate ?? "human" },
  gateApproved: over.gateApproved ?? false,
});

describe("main agent tool rules", () => {
  test("names the eleven main agent tools", () => {
    expect([...MAIN_AGENT_TOOLS].toSorted()).toEqual([
      "acknowledge_message",
      "ask_question",
      "edit_spec_delta",
      "hand_back_message",
      "next_phase",
      "reply_to_request",
      "report_progress",
      "request_gate",
      "return_to_phase",
      "write_change_document",
      "write_plan",
    ]);
  });

  test("Every phase kind", () => {
    for (const state of STATES) {
      for (const tool of MAIN_AGENT_TOOLS) {
        expect({ state, tool, refusal: changeToolRefusal(tool, state) }).toEqual({
          state,
          tool,
          refusal: expected(tool, state),
        });
      }
      expect({ state, allowed: allowedChangeTools(state) }).toEqual({
        state,
        allowed: MAIN_AGENT_TOOLS.filter((t) => expected(t, state) === undefined).toSorted(),
      });
    }
  });

  test("Approved gate freezes the drafts", () => {
    const approved = specifying({ gateApproved: true });
    for (const tool of ["write_change_document", "edit_spec_delta", "request_gate"] as const) {
      expect(changeToolRefusal(tool, approved)).toBe("the gate of this iteration is approved");
    }
  });

  test("Phase without a gate", () => {
    const ungated = specifying({ gate: "self" });
    expect(changeToolRefusal("request_gate", ungated)).toBe("this phase has no gate");
    expect(allowedChangeTools(ungated)).not.toContain("request_gate");
    expect(changeToolRefusal("edit_spec_delta", ungated)).toBeUndefined();
  });

  test("Approved Plan gate closes the plan", () => {
    const approved: Started = {
      stage: "started",
      paused: false,
      phase: { id: "plan", kind: "plan", iteration: 1, gate: "escalating" },
      gateApproved: true,
    };
    for (const tool of ["write_plan", "request_gate"] as const) {
      expect(changeToolRefusal(tool, approved)).toBe("the gate of this iteration is approved");
    }
    expect(changeToolRefusal("next_phase", approved)).toBeUndefined();
  });

  test("Paused change", () => {
    const paused = specifying({ paused: true });
    expect(changeToolRefusal("ask_question", paused)).toBe("the change is paused");
    expect(changeToolRefusal("next_phase", paused)).toBe("the change is paused");
    expect(changeToolRefusal("reply_to_request", paused)).toBeUndefined();
  });
});
