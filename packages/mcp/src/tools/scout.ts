import { err, ok } from "@livespec/contracts";
import * as v from "valibot";
import { defineTool, type AnyTool, type ToolContext } from "../domain/tool.ts";
import {
  SCOUT_EVIDENCE_CAPS,
  type ScoutAgentPorts,
  type ScoutSurveys,
  type ScoutSurveyStateName,
} from "../scout-ports.ts";
import { failed } from "./port-errors.ts";
import { int, line, list, text } from "./schema.ts";

const ROLES = ["scout"] as const;

const SURVEY_TOOLS = ["record_scout_findings", "submit_scout_result"] as const;

function surveyRefusal(state: ScoutSurveyStateName | undefined): string | undefined {
  if (state === undefined) return "this session has no survey";
  if (state === "submitted") return "the survey is submitted";
  if (state === "abandoned") return "the survey is closed";
  return undefined;
}

/** The scout tools that a survey in `state` allows, sorted by name; `undefined` is no survey. */
export function allowedSurveyTools(state: ScoutSurveyStateName | undefined): readonly string[] {
  return surveyRefusal(state) === undefined ? SURVEY_TOOLS.toSorted() : [];
}

/** The tool's state check on the survey of the binding's task. */
function stateCheck(surveys: ScoutSurveys) {
  return async (ctx: ToolContext) => {
    const refusal = surveyRefusal(await surveys.stateOf(ctx.binding.taskId));
    return refusal === undefined ? ok(undefined) : err({ message: refusal });
  };
}

const CAPS = SCOUT_EVIDENCE_CAPS;

/** Scout evidence: the caps are the scouts domain's, not the Shaping tool's. */
const scoutEvidence = v.variant("kind", [
  v.strictObject({ kind: v.literal("file"), path: text(CAPS.path), line: int(1) }),
  v.strictObject({
    kind: v.literal("command"),
    command: text(CAPS.command),
    output: text(CAPS.output),
  }),
  v.strictObject({ kind: v.literal("link"), url: text(CAPS.url) }),
]);

const recordArgs = v.strictObject({
  findings: list(
    v.strictObject({
      text: text(2000),
      files: list(v.strictObject({ path: text(500), line: v.exactOptional(int(1)) }), 1, 20),
      evidence: list(scoutEvidence, 1, 20),
    }),
    1,
    50,
  ),
});

function recordScoutFindingsTool(ports: ScoutAgentPorts): AnyTool {
  return defineTool({
    name: "record_scout_findings",
    description:
      "Record findings of your survey, each with its files and evidence. " +
      "Valid findings are stored together; the rest come back with their issues.",
    roles: ROLES,
    args: recordArgs,
    check: stateCheck(ports.surveys),
    async run(ctx, args) {
      const recorded = await ports.surveys.record(ctx.binding.taskId, args.findings);
      return recorded.ok ? ok(recorded.value) : failed(recorded.error);
    },
  });
}

const submitArgs = v.strictObject({
  summary: v.pipe(v.string(), v.minLength(1), v.maxLength(4000)),
  openPoints: list(line(1, 500), 0, 20),
});

function submitScoutResultTool(ports: ScoutAgentPorts): AnyTool {
  return defineTool({
    name: "submit_scout_result",
    description:
      "Submit the result of your survey: a summary and the points still open. " +
      "The survey closes and your dispatching session receives the result.",
    roles: ROLES,
    args: submitArgs,
    check: stateCheck(ports.surveys),
    async run(ctx, args) {
      const submitted = await ports.surveys.submit(ctx.binding.taskId, args);
      return submitted.ok ? ok(submitted.value) : failed(submitted.error);
    },
  });
}

export function createScoutTools(ports: ScoutAgentPorts): readonly AnyTool[] {
  return [recordScoutFindingsTool(ports), submitScoutResultTool(ports)];
}
