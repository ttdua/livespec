import { describe, expect, test } from "bun:test";
import {
  allowedShapingTools,
  SHAPING_AGENT_TOOLS,
  shapingToolRefusal,
  type ShapingAgentTool,
} from "../../src/domain/shaping-tools.ts";
import type { ShapingStateView } from "../../src/shaping-ports.ts";

const WHILE_IN_REVIEW: readonly ShapingAgentTool[] = [
  "reply_to_request",
  "acknowledge_message",
  "report_progress",
];

const STATES: ShapingStateView[] = (["queued", "active", "approved", "declined"] as const).flatMap(
  (stage) => [false, true].map((inReview) => ({ stage, inReview })),
);

function expected(tool: ShapingAgentTool, s: ShapingStateView): string | undefined {
  if (s.stage === "queued") return "the shaping is queued";
  if (s.stage !== "active") return "the shaping is closed";
  return s.inReview && !WHILE_IN_REVIEW.includes(tool) ? "the brief is in review" : undefined;
}

describe("Shaping agent tool rules", () => {
  test("names the seven Shaping agent tools", () => {
    expect([...SHAPING_AGENT_TOOLS].toSorted()).toEqual([
      "acknowledge_message",
      "ask_question",
      "dispatch_subagent",
      "record_findings",
      "reply_to_request",
      "report_progress",
      "submit_shaping_brief",
    ]);
  });

  test("refuses by stage, then keeps only the talking tools during a review", () => {
    for (const state of STATES) {
      for (const tool of SHAPING_AGENT_TOOLS) {
        expect({ state, tool, refusal: shapingToolRefusal(tool, state) }).toEqual({
          state,
          tool,
          refusal: expected(tool, state),
        });
      }
      expect({ state, allowed: allowedShapingTools(state) }).toEqual({
        state,
        allowed: SHAPING_AGENT_TOOLS.filter((t) => expected(t, state) === undefined).toSorted(),
      });
    }
    expect(allowedShapingTools({ stage: "active", inReview: true })).toEqual([
      "acknowledge_message",
      "reply_to_request",
      "report_progress",
    ]);
  });
});
