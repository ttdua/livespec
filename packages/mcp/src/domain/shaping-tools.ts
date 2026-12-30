import type { ShapingStateView } from "../shaping-ports.ts";

export const SHAPING_AGENT_TOOLS = [
  "record_findings",
  "ask_question",
  "submit_shaping_brief",
  "dispatch_subagent",
  "reply_to_request",
  "acknowledge_message",
  "report_progress",
] as const;

export type ShapingAgentTool = (typeof SHAPING_AGENT_TOOLS)[number];

const ALLOWED_IN_REVIEW: Readonly<Record<ShapingAgentTool, boolean>> = {
  record_findings: false,
  ask_question: false,
  submit_shaping_brief: false,
  dispatch_subagent: false,
  reply_to_request: true,
  acknowledge_message: true,
  report_progress: true,
};

/** Why `tool` may not run on a Shaping in state `s`, the first reason only; `undefined` when it may. */
export function shapingToolRefusal(
  tool: ShapingAgentTool,
  s: ShapingStateView,
): string | undefined {
  if (s.stage === "queued") return "the shaping is queued";
  if (s.stage !== "active") return "the shaping is closed";
  if (s.inReview && !ALLOWED_IN_REVIEW[tool]) return "the brief is in review";
  return undefined;
}

/** The Shaping agent tools that a Shaping in state `s` allows, sorted by name. */
export function allowedShapingTools(s: ShapingStateView): readonly string[] {
  return SHAPING_AGENT_TOOLS.filter((tool) => shapingToolRefusal(tool, s) === undefined).toSorted();
}
