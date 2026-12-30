import { describe, expect, test } from "bun:test";
import { PHASE_KINDS, type PhaseKind } from "@livespec/contracts";
import {
  allowedChangeTools,
  changeToolRefusal,
  MAIN_AGENT_TOOLS,
  type ChangeToolState,
  type MainAgentTool,
} from "../../src/domain/change-tools.ts";

const DRAFTING: readonly MainAgentTool[] = [
  "write_change_document",
  "edit_spec_delta",
  "request_gate",
];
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
  if (!DRAFTING.includes(tool)) return undefined;
  if (s.phase.kind !== "specify") return `${tool} is not allowed in a ${s.phase.kind} phase`;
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
  test("names the eight main agent tools", () => {
    expect([...MAIN_AGENT_TOOLS].toSorted()).toEqual([
      "acknowledge_message",
      "ask_question",
      "edit_spec_delta",
      "hand_back_message",
      "reply_to_request",
      "report_progress",
      "request_gate",
      "write_change_document",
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
    for (const tool of DRAFTING) {
      expect(changeToolRefusal(tool, approved)).toBe("the gate of this iteration is approved");
    }
  });

  test("Phase without a gate", () => {
    const ungated = specifying({ gate: "self" });
    expect(changeToolRefusal("request_gate", ungated)).toBe("this phase has no gate");
    expect(allowedChangeTools(ungated)).not.toContain("request_gate");
    expect(changeToolRefusal("edit_spec_delta", ungated)).toBeUndefined();
  });

  test("Paused change", () => {
    const paused = specifying({ paused: true });
    expect(changeToolRefusal("ask_question", paused)).toBe("the change is paused");
    expect(changeToolRefusal("reply_to_request", paused)).toBeUndefined();
  });
});
