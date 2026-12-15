import { domainError, err, isRecord, ok, PRIORITIES } from "@livespec/contracts";
import { parseReference, type Reference } from "@livespec/references";
import * as v from "valibot";
import { defineTool, type AnyTool, type ToolContext } from "../domain/tool.ts";
import type {
  FindingInput,
  PortError,
  PortIssue,
  ShapingAgentPorts,
  ShapingStates,
} from "../shaping-ports.ts";
import { checkShapingState } from "./shaping-state.ts";

const ROLES = ["shaping"] as const;

const text = (max: number) => v.pipe(v.string(), v.maxLength(max));
const line = (min: number, max: number) =>
  v.pipe(v.string(), v.minLength(min), v.maxLength(max), v.regex(/^[^\r\n]*$/, "must be one line"));
const list = <T extends v.GenericSchema>(item: T, min: number, max: number) =>
  v.pipe(v.array(item), v.minLength(min), v.maxLength(max));
const int = (min: number) => v.pipe(v.number(), v.integer(), v.minValue(min));

// ---------- failure messages (design D3) ----------

const strings = (x: unknown): readonly string[] =>
  Array.isArray(x) ? x.filter((s): s is string => typeof s === "string") : [];

function issuePairs(x: unknown): readonly string[] {
  if (!Array.isArray(x)) return [];
  return x.flatMap((i: unknown) =>
    isRecord(i) && typeof i.path === "string" && typeof i.message === "string"
      ? [`${i.path}: ${i.message}`]
      : [],
  );
}

/** `message: path: message; …`, or the missing fields or unresolved references. */
function issueMessage(error: PortError): string {
  const d = error.details ?? {};
  const parts = [...issuePairs(d["issues"]), ...strings(d["missing"]), ...strings(d["references"])];
  return parts.length === 0 ? error.message : `${error.message}: ${parts.join("; ")}`;
}

const failed = (error: PortError) => err(domainError(error.code, issueMessage(error)));

/** The tool's state check, refusing with the first reason (design D2). */
function stateCheck(states: ShapingStates, allowInReview: boolean) {
  return async (ctx: ToolContext) => {
    const checked = await checkShapingState(states, ctx.binding, { allowInReview });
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

const evidence = v.variant("kind", [
  v.strictObject({ kind: v.literal("file"), path: text(500), line: int(1) }),
  v.strictObject({ kind: v.literal("command"), command: text(2000), output: text(20000) }),
  v.strictObject({ kind: v.literal("link"), url: text(2000) }),
]);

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
    check: stateCheck(ports.states, false),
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
      "existing changes, or a reason when no change is needed. The returned review request id " +
      "is not a stored request yet (tracked by ttdua/livespec#195).",
    roles: ROLES,
    args: briefArgs,
    check: stateCheck(ports.states, false),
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

const OPTION_IDS = ["a", "b", "c", "d"] as const;

const questionArgs = v.strictObject({
  question: line(1, 300),
  whyNow: text(2000),
  candidates: list(
    v.strictObject({
      label: text(200),
      consequence: text(1000),
      recommended: v.exactOptional(v.boolean()),
    }),
    2,
    4,
  ),
  evidence: list(text(400), 1, 20),
  ifLater: text(1000),
});

function parseEvidence(texts: readonly string[]) {
  const refs: Reference[] = [];
  for (const [i, t] of texts.entries()) {
    const parsed = parseReference(t);
    if (!parsed.ok) {
      return err(domainError("invalid-reference", `evidence.${i}: ${parsed.error.message} ${t}`));
    }
    refs.push(parsed.value);
  }
  return ok(refs);
}

function askQuestionTool(ports: ShapingAgentPorts): AnyTool {
  return defineTool({
    name: "ask_question",
    description:
      "Ask the user a non-blocking question about the bound Shaping, with 2 to 4 candidate " +
      "answers, evidence references and what you will do until it is answered.",
    roles: ROLES,
    args: questionArgs,
    check: stateCheck(ports.states, false),
    async run(ctx, args) {
      const evidenceRefs = parseEvidence(args.evidence);
      if (!evidenceRefs.ok) return evidenceRefs;
      const asked = await ports.questions.ask({
        shapingId: shapingOf(ctx),
        projectId: ctx.binding.projectId,
        asker: ctx.binding.sessionId,
        ask: args.question,
        whyNow: args.whyNow,
        options: args.candidates.map((c, i) => ({
          id: OPTION_IDS[i] ?? String(i),
          label: c.label,
          consequence: c.consequence,
          recommended: c.recommended ?? false,
        })),
        evidence: evidenceRefs.value,
        onLater: args.ifLater,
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
    check: stateCheck(ports.states, false),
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
    check: stateCheck(ports.states, true),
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
    check: stateCheck(ports.states, true),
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
    acknowledgeMessageTool(ports),
    reportProgressTool(ports),
  ];
}
