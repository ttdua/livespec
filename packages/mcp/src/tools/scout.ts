import { err, ok } from "@livespec/contracts";
import * as v from "valibot";
import { defineTool, type AnyTool, type ToolContext } from "../domain/tool.ts";
import type { ScoutAgentPorts, ScoutSurveys } from "../scout-ports.ts";
import { failed } from "./port-errors.ts";

const ROLES = ["scout"] as const;

const text = (max: number) => v.pipe(v.string(), v.maxLength(max));
const line = (min: number, max: number) =>
  v.pipe(v.string(), v.minLength(min), v.maxLength(max), v.regex(/^[^\r\n]*$/, "must be one line"));
const list = <T extends v.GenericSchema>(item: T, min: number, max: number) =>
  v.pipe(v.array(item), v.minLength(min), v.maxLength(max));
const int = (min: number) => v.pipe(v.number(), v.integer(), v.minValue(min));

const REFUSALS = {
  none: "this session has no survey",
  submitted: "the survey is submitted",
  abandoned: "the survey is closed",
} as const;

/** The tool's state check on the survey of the binding's task, first reason first. */
function stateCheck(surveys: ScoutSurveys) {
  return async (ctx: ToolContext) => {
    const state = await surveys.stateOf(ctx.binding.taskId);
    if (state === undefined) return err({ message: REFUSALS.none });
    if (state === "submitted") return err({ message: REFUSALS.submitted });
    if (state === "abandoned") return err({ message: REFUSALS.abandoned });
    return ok(undefined);
  };
}

const evidence = v.variant("kind", [
  v.strictObject({ kind: v.literal("file"), path: text(500), line: int(1) }),
  v.strictObject({ kind: v.literal("command"), command: text(2000), output: text(20000) }),
  v.strictObject({ kind: v.literal("link"), url: text(2000) }),
]);

const recordArgs = v.strictObject({
  findings: list(
    v.strictObject({
      text: text(2000),
      files: list(v.strictObject({ path: text(500), line: v.exactOptional(int(1)) }), 1, 20),
      evidence: list(evidence, 1, 20),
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
