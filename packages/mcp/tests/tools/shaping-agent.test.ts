import { describe, expect, test } from "bun:test";
import { domainError, idOf, type SessionRole } from "@livespec/contracts";
import { ManualClock } from "@livespec/contracts/fakes";
import type { SessionBinding } from "../../src/domain/binding.ts";
import type { ReferenceReader } from "../../src/ports.ts";
import type { FindingInput, ShapingStateView } from "../../src/shaping-ports.ts";
import { createToolRegistry } from "../../src/services/registry.ts";
import { createToolCalls } from "../../src/services/tool-calls.ts";
import { fakeProjectForge } from "../testing/project-forge.ts";
import { RecordingAuditLog } from "../testing/recording-audit-log.ts";
import { recordingLogger, recordingTracer } from "../testing/recording.ts";
import { createInMemoryShapingAgentPorts } from "../testing/shaping-ports.ts";
import { InMemoryStatusReader } from "../testing/status-reader.ts";
import { createShapingAgentTools } from "../../src/tools/shaping-agent.ts";
import { createSharedReadTools } from "../../src/tools/shared-read.ts";

const SH = idOf("shaping", "sh1");
const S1 = idOf("session", "s1");
const P1 = idOf("project", "p1");

const bind = (role: SessionRole = "shaping"): SessionBinding => ({
  sessionId: S1,
  projectId: P1,
  subject: { kind: "shaping", id: SH },
  role,
  taskId: "shaping:sh1",
});

const noReferences: ReferenceReader = {
  search: async () => [],
  resolve: async () => ({ status: "missing", referencedVersion: 1 }),
};

const READ_TOOLS = ["get_status", "read_item", "search_project", "read_forge"];
const AGENT_TOOLS = [
  "record_findings",
  "ask_question",
  "submit_shaping_brief",
  "dispatch_subagent",
  "reply_to_request",
  "acknowledge_message",
  "report_progress",
];

const finding = (claim = "rateLimit is called twice"): FindingInput => ({
  claim,
  status: "confirmed",
  evidence: [{ kind: "file", path: "src/limit.ts", line: 12 }],
});

const change = {
  base: "rate-limit",
  intent: "Limit requests",
  scope: "the API",
  outOfScope: "the UI",
  affected: ["api"],
  constraints: [],
  openQuestions: [],
  dependsOn: [],
  tags: ["perf"],
  covers: [12],
};

const brief = { decisions: ["use a token bucket"], changes: [change], amendments: [] };

const askArgs = (recommended: [boolean, boolean] = [false, true]) => ({
  question: "Which limiter should we use?",
  whyNow: "the brief depends on it",
  candidates: [
    { label: "Token bucket", consequence: "allows bursts", recommended: recommended[0] },
    { label: "Fixed window", consequence: "simpler", recommended: recommended[1] },
  ],
  evidence: ["ref:requirement/r1@1"],
  ifLater: "I keep investigating the callers",
});

const VALID_ARGS: Record<string, Record<string, unknown>> = {
  record_findings: { findings: [finding()] },
  ask_question: askArgs(),
  submit_shaping_brief: brief,
  dispatch_subagent: { task: "list every caller of rateLimit" },
  reply_to_request: { request: "rq-1", text: "The limit is per address." },
  acknowledge_message: { line: "looking at the limiter now" },
  report_progress: { text: "surveyed three call sites" },
};

function setup(view: ShapingStateView = { stage: "active", inReview: false }) {
  const ports = createInMemoryShapingAgentPorts();
  ports.setState(SH, view);
  const registry = createToolRegistry();
  const shared = createSharedReadTools({
    status: new InMemoryStatusReader(),
    references: noReferences,
    projectForge: fakeProjectForge({}),
  });
  for (const t of [...shared, ...createShapingAgentTools(ports)]) registry.register(t);
  const calls = createToolCalls({
    registry,
    audit: new RecordingAuditLog(),
    logger: recordingLogger(),
    tracer: recordingTracer(),
    clock: new ManualClock(new Date(0)),
  });
  const call = (name: string, args: unknown, binding = bind()) => calls.call(binding, name, args);
  const writes = () =>
    ports.calls.findings.length +
    ports.calls.briefs.length +
    ports.calls.progress.length +
    ports.calls.questions.length +
    ports.calls.scouts.length +
    ports.calls.acks.length +
    ports.calls.replies.length;
  return { ports, registry, call, writes };
}

describe("Shaping agent tool set", () => {
  test("Only Shaping sessions see the tools", () => {
    const { registry } = setup();
    const names = (role: SessionRole) => registry.list(role).map((t) => t.name);
    expect(names("shaping").toSorted()).toEqual([...READ_TOOLS, ...AGENT_TOOLS].toSorted());
    expect(names("main").toSorted()).toEqual(READ_TOOLS.toSorted());
  });

  test("Another role cannot call them", async () => {
    const s = setup();
    const r = await s.call("record_findings", VALID_ARGS.record_findings, bind("scout"));
    expect(r.outcome).toBe("unavailable");
    expect(s.writes()).toBe(0);
  });

  test("rejects scope keys", async () => {
    const s = setup();
    for (const name of AGENT_TOOLS) {
      const r = await s.call(name, { ...VALID_ARGS[name], projectId: "p2" });
      expect({ name, outcome: r.outcome }).toEqual({ name, outcome: "invalid" });
    }
    expect(s.writes()).toBe(0);
  });
});

describe("Shaping state check", () => {
  test("Findings refused during review", async () => {
    const s = setup({ stage: "active", inReview: true });
    expect(await s.call("record_findings", VALID_ARGS.record_findings)).toEqual({
      outcome: "refused",
      message: "the brief is in review",
    });
    expect(s.ports.calls.findings).toEqual([]);
  });

  test("Every refusing tool is refused during review", async () => {
    const s = setup({ stage: "active", inReview: true });
    const refusing = [
      "record_findings",
      "ask_question",
      "submit_shaping_brief",
      "dispatch_subagent",
    ];
    for (const name of refusing) {
      expect({ name, r: await s.call(name, VALID_ARGS[name]) }).toEqual({
        name,
        r: { outcome: "refused", message: "the brief is in review" },
      });
    }
    expect(s.writes()).toBe(0);
  });

  test("Progress allowed during review", async () => {
    const s = setup({ stage: "active", inReview: true });
    expect(await s.call("report_progress", { text: "still here" })).toEqual({
      outcome: "ok",
      data: {},
    });
    expect(s.ports.calls.progress).toEqual(["still here"]);
  });

  test("Reply allowed during review", async () => {
    const s = setup({ stage: "active", inReview: true });
    expect(await s.call("reply_to_request", VALID_ARGS.reply_to_request)).toEqual({
      outcome: "ok",
      data: {},
    });
    expect(s.ports.calls.replies).toEqual([
      { by: S1, request: "rq-1", text: "The limit is per address." },
    ]);
  });

  test("Every tool refused on a queued Shaping", async () => {
    const s = setup({ stage: "queued", inReview: false });
    for (const name of AGENT_TOOLS) {
      expect(await s.call(name, VALID_ARGS[name])).toEqual({
        outcome: "refused",
        message: "the shaping is queued",
      });
    }
    expect(s.writes()).toBe(0);
  });

  test("Every tool refused on a closed Shaping", async () => {
    const s = setup({ stage: "declined", inReview: false });
    for (const name of AGENT_TOOLS) {
      expect(await s.call(name, VALID_ARGS[name])).toEqual({
        outcome: "refused",
        message: "the shaping is closed",
      });
    }
    expect(s.writes()).toBe(0);
  });

  test("Session bound to a change", async () => {
    const s = setup();
    const binding: SessionBinding = {
      ...bind(),
      subject: { kind: "change", id: idOf("change", "c1") },
    };
    expect(await s.call("report_progress", { text: "x" }, binding)).toEqual({
      outcome: "refused",
      message: "this session is not bound to a Shaping",
    });
  });

  test("State changed after the check", async () => {
    const s = setup();
    s.ports.refuseNext("brief", domainError("brief-in-review", "the brief is in review"));
    expect(await s.call("submit_shaping_brief", brief)).toMatchObject({
      outcome: "failed",
      code: "brief-in-review",
    });
  });
});

describe("record_findings", () => {
  test("Mixed batch", async () => {
    const s = setup();
    const r = await s.call("record_findings", { findings: [finding(), finding("  ")] });
    expect(r).toEqual({
      outcome: "ok",
      data: {
        recorded: [0],
        rejected: [{ index: 1, issues: [{ path: "claim", message: "must not be blank" }] }],
      },
    });
    expect(s.ports.calls.findings).toEqual([[finding()]]);
  });

  test("Every finding rejected", async () => {
    const s = setup();
    const r = await s.call("record_findings", { findings: [finding(""), finding(" ")] });
    expect(r).toMatchObject({
      outcome: "ok",
      data: { recorded: [], rejected: [{ index: 0 }, { index: 1 }] },
    });
    expect(s.ports.calls.findings).toEqual([]);
  });

  test("Malformed arguments", async () => {
    const s = setup();
    const screenshot = { ...finding(), evidence: [{ kind: "screenshot", path: "a.png" }] };
    for (const args of [{ findings: [] }, { findings: [screenshot] }]) {
      expect((await s.call("record_findings", args)).outcome).toBe("invalid");
    }
    expect(s.ports.calls.findings).toEqual([]);
  });

  test("A batch refusal after the check fails with its code", async () => {
    const s = setup();
    s.ports.refuseNext("findings", domainError("shaping-closed", "the shaping is closed"));
    expect(await s.call("record_findings", VALID_ARGS.record_findings)).toMatchObject({
      outcome: "failed",
      code: "shaping-closed",
    });
  });
});

describe("submit_shaping_brief", () => {
  test("Brief opens the review", async () => {
    const s = setup();
    expect(await s.call("submit_shaping_brief", brief)).toEqual({
      outcome: "ok",
      data: { round: 1, requestId: "rq-1" },
    });
    expect(s.ports.calls.briefs).toEqual([brief]);
  });

  test("Missing required key", async () => {
    const s = setup();
    const { intent: _intent, ...noIntent } = change;
    const r = await s.call("submit_shaping_brief", { ...brief, changes: [noIntent] });
    expect(r.outcome).toBe("invalid");
    if (r.outcome === "invalid") {
      expect(r.issues.map((i) => i.path)).toContain("changes.0.intent");
    }
    expect(s.ports.calls.briefs).toEqual([]);
  });

  test("Missing no-change reason", async () => {
    const s = setup();
    const r = await s.call("submit_shaping_brief", { decisions: [], changes: [], amendments: [] });
    expect(r).toMatchObject({ outcome: "failed", code: "invalid-brief" });
    if (r.outcome === "failed") expect(r.message).toContain("noChangeReason: ");
  });

  test("Amendment maps to the change", async () => {
    const s = setup();
    const amendment = { change: "c-7", note: "also cover #12", covers: [12] };
    const r = await s.call("submit_shaping_brief", { ...brief, amendments: [amendment] });
    expect(r.outcome).toBe("ok");
    expect(s.ports.calls.briefs[0]?.amendments).toEqual([
      { changeId: "c-7", note: "also cover #12", covers: [12] },
    ]);
  });

  test("priority and noChangeReason pass through only when given", async () => {
    const s = setup();
    const withPriority = { ...brief, changes: [{ ...change, priority: "high" }] };
    await s.call("submit_shaping_brief", withPriority);
    await s.call("submit_shaping_brief", { decisions: [], changes: [], amendments: [] });
    expect(s.ports.calls.briefs[0]?.changes[0]?.priority).toBe("high");
    expect(Object.keys(s.ports.calls.briefs[0] ?? {})).not.toContain("noChangeReason");
  });

  test("A no-change reason reaches the port", async () => {
    const s = setup();
    const noChange = { decisions: [], changes: [], amendments: [], noChangeReason: "dup" };
    expect(await s.call("submit_shaping_brief", noChange)).toEqual({
      outcome: "ok",
      data: { round: 1, requestId: "rq-1" },
    });
    expect(s.ports.calls.briefs).toEqual([
      { decisions: [], changes: [], amendments: [], noChangeReason: "dup" },
    ]);
  });
});

describe("ask_question", () => {
  test("Question opened for the Shaping", async () => {
    const s = setup();
    const r = await s.call("ask_question", askArgs());
    expect(r).toEqual({ outcome: "ok", data: { requestId: "rq-q1" } });
    expect(s.ports.calls.questions).toEqual([
      {
        shapingId: SH,
        projectId: P1,
        asker: S1,
        ask: "Which limiter should we use?",
        whyNow: "the brief depends on it",
        options: [
          { id: "a", label: "Token bucket", consequence: "allows bursts", recommended: false },
          { id: "b", label: "Fixed window", consequence: "simpler", recommended: true },
        ],
        evidence: [{ kind: "requirement", id: "r1", version: 1 }],
        onLater: "I keep investigating the callers",
      },
    ]);
  });

  test("Too few candidates", async () => {
    const s = setup();
    const args = askArgs();
    const r = await s.call("ask_question", { ...args, candidates: args.candidates.slice(0, 1) });
    expect(r.outcome).toBe("invalid");
    expect(s.ports.calls.questions).toEqual([]);
  });

  test("Two recommended candidates", async () => {
    const s = setup();
    const r = await s.call("ask_question", askArgs([true, true]));
    expect(r).toMatchObject({ outcome: "failed", code: "incomplete-request" });
    if (r.outcome === "failed") expect(r.message).toContain("options");
  });

  test("Unresolved evidence", async () => {
    const s = setup();
    const refused = domainError("unresolved-evidence", "evidence does not resolve", {
      references: ["ref:requirement/r1@1"],
    });
    s.ports.refuseNext("question", refused);
    const r = await s.call("ask_question", askArgs());
    expect(r).toMatchObject({ outcome: "failed", code: "unresolved-evidence" });
    if (r.outcome === "failed") expect(r.message).toContain("ref:requirement/r1@1");
  });

  test("A reference text that does not parse names its index", async () => {
    const s = setup();
    const r = await s.call("ask_question", {
      ...askArgs(),
      evidence: ["ref:requirement/r1@1", "chg:c1"],
    });
    expect(r).toMatchObject({ outcome: "failed", code: "invalid-reference" });
    if (r.outcome === "failed")
      expect(r.message).toBe(
        "evidence.1: invalid reference chg:c1; expected ref:<kind>/<id>@<version>",
      );
    expect(s.ports.calls.questions).toEqual([]);
  });

  test("Candidates without recommended default to false", async () => {
    const s = setup();
    const args = askArgs();
    const candidates = args.candidates.map(({ label, consequence }) => ({ label, consequence }));
    await s.call("ask_question", { ...args, candidates });
    expect(s.ports.calls.questions[0]?.options.map((o) => o.recommended)).toEqual([false, false]);
  });
});

describe("dispatch_subagent", () => {
  test("Scout started with its task", async () => {
    const s = setup();
    const r = await s.call("dispatch_subagent", { task: "list every caller of rateLimit" });
    expect(r).toEqual({ outcome: "ok", data: { sessionId: "scout-1" } });
    expect(s.ports.calls.scouts).toEqual([
      { caller: S1, projectId: P1, shapingId: SH, task: "list every caller of rateLimit" },
    ]);
    const sessionId = idOf("session", "scout-1");
    expect(s.ports.calls.surveys).toEqual([
      { sessionId, dispatcher: S1, task: "list every caller of rateLimit" },
    ]);
    expect(s.ports.calls.tasks).toEqual([{ sessionId, task: "list every caller of rateLimit" }]);
  });

  test("Survey not opened", async () => {
    const s = setup();
    s.ports.failSurvey("store-failed");
    expect(await s.call("dispatch_subagent", { task: "x" })).toMatchObject({
      outcome: "failed",
      code: "store-failed",
    });
    expect(s.ports.calls.closedScouts).toEqual([idOf("session", "scout-1")]);
    expect(s.ports.calls.tasks).toEqual([]);
    expect(s.ports.calls.surveys).toEqual([]);
  });

  test("Caller session missing", async () => {
    const s = setup();
    s.ports.refuseNext("scout", domainError("session-not-found", "the session was not found"));
    expect(await s.call("dispatch_subagent", { task: "x" })).toMatchObject({
      outcome: "failed",
      code: "session-not-found",
    });
    expect(s.ports.calls.scouts).toEqual([]);
  });

  test("No role can be chosen", async () => {
    const s = setup();
    const r = await s.call("dispatch_subagent", { task: "x", kind: "implementer" });
    expect(r.outcome).toBe("invalid");
    expect(s.ports.calls.scouts).toEqual([]);
  });
});

describe("acknowledge_message", () => {
  test("Acknowledge the user's message", async () => {
    const s = setup();
    const r = await s.call("acknowledge_message", { line: "looking at the limiter now" });
    expect(r).toEqual({ outcome: "ok", data: { inputId: "in-1" } });
    expect(s.ports.calls.acks).toEqual([{ session: S1, line: "looking at the limiter now" }]);
  });

  test("Invalid line", async () => {
    const s = setup();
    for (const line of ["x".repeat(201), "a\nb"]) {
      expect((await s.call("acknowledge_message", { line })).outcome).toBe("invalid");
    }
    expect(s.ports.calls.acks).toEqual([]);
    expect(await s.call("acknowledge_message", { line: "   " })).toMatchObject({
      outcome: "failed",
      code: "invalid-input",
    });
  });

  test("Nothing to acknowledge", async () => {
    const s = setup();
    const nothing = domainError("nothing-to-acknowledge", "no instruction to acknowledge");
    s.ports.refuseNext("ack", nothing);
    expect(await s.call("acknowledge_message", { line: "ok" })).toMatchObject({
      outcome: "failed",
      code: "nothing-to-acknowledge",
    });
  });
});

describe("report_progress", () => {
  test("Progress on the timeline", async () => {
    const s = setup();
    expect(await s.call("report_progress", { text: "surveyed three call sites" })).toEqual({
      outcome: "ok",
      data: {},
    });
    expect(s.ports.calls.progress).toEqual(["surveyed three call sites"]);
  });

  test("Multi-line progress is invalid", async () => {
    const s = setup();
    expect((await s.call("report_progress", { text: "a\nb" })).outcome).toBe("invalid");
    expect(s.ports.calls.progress).toEqual([]);
  });
});
