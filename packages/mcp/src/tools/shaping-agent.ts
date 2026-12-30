import { err, ok, PRIORITIES } from "@livespec/contracts";
import * as v from "valibot";
import type { ShapingAgentTool } from "../domain/shaping-tools.ts";
import { defineTool, type AnyTool, type ToolContext } from "../domain/tool.ts";
import type {
  FindingInput,
  PortIssue,
  ShapingAgentPorts,
  ShapingStates,
} from "../shaping-ports.ts";
import { failed } from "./port-errors.ts";
import { questionArgs, questionContentOf, REFERENCE_HINT } from "./question-args.ts";
import { replyTool } from "./reply.ts";
import { evidence, int, line, list, text } from "./schema.ts";
import { checkShapingState } from "./shaping-state.ts";

const ROLES = ["shaping"] as const;

/** The tool's state check, refusing with the first reason (design D2). */
function stateCheck(states: ShapingStates, tool: ShapingAgentTool) {
  return async (ctx: ToolContext) => {
    const checked = await checkShapingState(states, ctx.binding, tool);
    return checked.ok ? ok(undefined) : err(checked.error);
  };
}

/** Handlers run after the check, so the binding names a Shaping. */
function shapingOf(ctx: ToolContext) {
  const { subject } = ctx.binding;
  if (subject.kind !== "shaping") throw new Error("Shaping tool ran without a Shaping binding");
  return subject.id;
}

// ---------- record_findings (design D5) ----------

const findingsArgs = v.strictObject({
  findings: list(
    v.strictObject({
      claim: text(2000),
      status: v.picklist(["confirmed", "refuted", "unclear"]),
      evidence: list(evidence, 1, 20),
    }),
    1,
    50,
  ),
});

function partition(ports: ShapingAgentPorts, findings: readonly FindingInput[]) {
  const valid: FindingInput[] = [];
  const recorded: number[] = [];
  const rejected: { index: number; issues: readonly PortIssue[] }[] = [];
  findings.forEach((item, index) => {
    const issues = ports.writes.findingIssues(item);
    if (issues.length === 0) {
      valid.push(item);
      recorded.push(index);
    } else rejected.push({ index, issues });
  });
  return { valid, recorded, rejected };
}

function recordFindingsTool(ports: ShapingAgentPorts): AnyTool {
  return defineTool({
    name: "record_findings",
    description:
      "Record findings about the bound Shaping, each with a status and evidence. " +
      "Valid findings are stored together; the rest come back with their issues.",
    roles: ROLES,
    args: findingsArgs,
    check: stateCheck(ports.states, "record_findings"),
    async run(ctx, args) {
      const { valid, recorded, rejected } = partition(ports, args.findings);
      if (valid.length > 0) {
        const written = await ports.writes.recordFindings(shapingOf(ctx), valid);
        if (!written.ok) return failed(written.error);
      }
      return ok({ recorded, rejected });
    },
  });
}

// ---------- submit_shaping_brief (design D6) ----------

const proposedChange = v.strictObject({
  base: text(41),
  intent: text(4000),
  scope: text(4000),
  outOfScope: text(4000),
  affected: list(text(500), 0, 50),
  constraints: list(text(500), 0, 50),
  openQuestions: list(text(500), 0, 50),
  tags: list(text(500), 0, 50),
  priority: v.exactOptional(v.picklist(PRIORITIES)),
  dependsOn: list(
    v.union([v.strictObject({ proposed: int(0) }), v.strictObject({ change: text(200) })]),
    0,
    20,
  ),
  covers: list(int(1), 0, 50),
});

const briefArgs = v.strictObject({
  decisions: list(text(2000), 0, 50),
  changes: list(proposedChange, 0, 20),
  amendments: list(
    v.strictObject({ change: text(200), note: text(4000), covers: list(int(1), 0, 50) }),
    0,
    20,
  ),
  noChangeReason: v.exactOptional(text(2000)),
});

function submitBriefTool(ports: ShapingAgentPorts): AnyTool {
  return defineTool({
    name: "submit_shaping_brief",
    description:
      "Submit the Shaping brief for review: decisions, proposed changes, amendments to " +
      "existing changes, or a reason when no change is needed. " +
      "The user answers the returned review request.",
    roles: ROLES,
    args: briefArgs,
    check: stateCheck(ports.states, "submit_shaping_brief"),
    async run(ctx, { amendments, ...rest }) {
      const brief = {
        ...rest,
        amendments: amendments.map(({ change, ...a }) => ({ changeId: change, ...a })),
      };
      const submitted = await ports.writes.submitBrief(shapingOf(ctx), brief);
      return submitted.ok ? ok(submitted.value) : failed(submitted.error);
    },
  });
}

// ---------- ask_question (design D7) ----------

function askQuestionTool(ports: ShapingAgentPorts): AnyTool {
  return defineTool({
    name: "ask_question",
    description:
      "Ask the user a non-blocking question about the bound Shaping, with 2 to 4 candidate " +
      "answers, evidence references and what you will do until it is answered. " +
      REFERENCE_HINT,
    roles: ROLES,
    args: questionArgs,
    check: stateCheck(ports.states, "ask_question"),
    async run(ctx, args) {
      const content = questionContentOf(args);
      if (!content.ok) return content;
      const asked = await ports.questions.ask({
        shapingId: shapingOf(ctx),
        projectId: ctx.binding.projectId,
        asker: ctx.binding.sessionId,
        ...content.value,
      });
      return asked.ok ? ok(asked.value) : failed(asked.error);
    },
  });
}

// ---------- dispatch_subagent (design D8) ----------

function dispatchSubagentTool(ports: ShapingAgentPorts): AnyTool {
  return defineTool({
    name: "dispatch_subagent",
    description:
      "Start a scout session for the bound Shaping in your working directory and give it a task.",
    roles: ROLES,
    args: v.strictObject({ task: v.pipe(v.string(), v.minLength(1), v.maxLength(4000)) }),
    check: stateCheck(ports.states, "dispatch_subagent"),
    async run(ctx, args) {
      const started = await ports.scouts.start({
        caller: ctx.binding.sessionId,
        projectId: ctx.binding.projectId,
        shapingId: shapingOf(ctx),
        task: args.task,
      });
      return started.ok ? ok(started.value) : failed(started.error);
    },
  });
}

// ---------- acknowledge_message (design D9) ----------

function acknowledgeMessageTool(ports: ShapingAgentPorts): AnyTool {
  return defineTool({
    name: "acknowledge_message",
    description:
      "Acknowledge the oldest message you received and have not acknowledged yet, with one line.",
    roles: ROLES,
    args: v.strictObject({ line: line(1, 200) }),
    check: stateCheck(ports.states, "acknowledge_message"),
    async run(ctx, args) {
      const acked = await ports.acknowledgements.acknowledgeNext(ctx.binding.sessionId, args.line);
      return acked.ok ? ok({ inputId: acked.value.inputId }) : failed(acked.error);
    },
  });
}

// ---------- report_progress (design D10) ----------

function reportProgressTool(ports: ShapingAgentPorts): AnyTool {
  return defineTool({
    name: "report_progress",
    description: "Report one line of progress on the bound Shaping's timeline.",
    roles: ROLES,
    args: v.strictObject({ text: line(1, 200) }),
    check: stateCheck(ports.states, "report_progress"),
    async run(ctx, args) {
      const recorded = await ports.writes.recordProgress(shapingOf(ctx), args.text);
      return recorded.ok ? ok({}) : failed(recorded.error);
    },
  });
}

export function createShapingAgentTools(ports: ShapingAgentPorts): readonly AnyTool[] {
  return [
    recordFindingsTool(ports),
    askQuestionTool(ports),
    submitBriefTool(ports),
    dispatchSubagentTool(ports),
    replyTool(ROLES, stateCheck(ports.states, "reply_to_request"), ports.replies),
    acknowledgeMessageTool(ports),
    reportProgressTool(ports),
  ];
}
