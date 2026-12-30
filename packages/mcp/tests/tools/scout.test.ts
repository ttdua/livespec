import { describe, expect, test } from "bun:test";
import { domainError, idOf, type SessionRole } from "@livespec/contracts";
import { ManualClock } from "@livespec/contracts/fakes";
import type { SessionBinding } from "../../src/domain/binding.ts";
import type { ReferenceReader } from "../../src/ports.ts";
import type { ScoutFindingArg, ScoutSurveyStateName } from "../../src/scout-ports.ts";
import { createToolRegistry } from "../../src/services/registry.ts";
import { createToolCalls } from "../../src/services/tool-calls.ts";
import { fakeProjectForge } from "../testing/project-forge.ts";
import { RecordingAuditLog } from "../testing/recording-audit-log.ts";
import { recordingLogger, recordingTracer } from "../testing/recording.ts";
import { createInMemoryScoutAgentPorts } from "../testing/scout-ports.ts";
import { createInMemoryShapingAgentPorts } from "../testing/shaping-ports.ts";
import { InMemoryStatusReader } from "../testing/status-reader.ts";
import { allowedSurveyTools, createScoutTools } from "../../src/tools/scout.ts";
import { createShapingAgentTools } from "../../src/tools/shaping-agent.ts";
import { createSharedReadTools } from "../../src/tools/shared-read.ts";

const SH = idOf("shaping", "sh1");
const CH = idOf("change", "c1");
const P1 = idOf("project", "p1");
const TASK = "shaping:sh1:scout:s9";

const bind = (
  role: SessionRole = "scout",
  subject: SessionBinding["subject"] = { kind: "shaping", id: SH },
): SessionBinding => ({
  sessionId: idOf("session", "s9"),
  projectId: P1,
  subject,
  role,
  taskId: TASK,
});

const noReferences: ReferenceReader = {
  search: async () => [],
  resolve: async () => ({ status: "missing", referencedVersion: 1 }),
};

const READ_TOOLS = ["get_status", "read_item", "search_project", "read_forge"];
const SCOUT_TOOLS = ["record_scout_findings", "submit_scout_result"];

const finding = (text = "rateLimit has three callers"): ScoutFindingArg => ({
  text,
  files: [{ path: "src/limit.ts", line: 12 }],
  evidence: [{ kind: "file", path: "src/limit.ts", line: 12 }],
});

const VALID_ARGS: Record<string, Record<string, unknown>> = {
  record_scout_findings: { findings: [finding()] },
  submit_scout_result: { summary: "three callers", openPoints: [] },
};

function setup(state: ScoutSurveyStateName | "none" = "open") {
  const ports = createInMemoryScoutAgentPorts();
  ports.setState(TASK, state === "none" ? undefined : state);
  const registry = createToolRegistry();
  const shared = createSharedReadTools({
    status: new InMemoryStatusReader(),
    references: noReferences,
    projectForge: fakeProjectForge({}),
  });
  const shaping = createInMemoryShapingAgentPorts();
  for (const t of [...shared, ...createShapingAgentTools(shaping), ...createScoutTools(ports)]) {
    registry.register(t);
  }
  const calls = createToolCalls({
    registry,
    audit: new RecordingAuditLog(),
    logger: recordingLogger(),
    tracer: recordingTracer(),
    clock: new ManualClock(new Date(0)),
  });
  const call = (name: string, args: unknown, binding = bind()) => calls.call(binding, name, args);
  const writes = () => ports.calls.records.length + ports.calls.submits.length;
  return { ports, registry, call, writes };
}

describe("scout tool set", () => {
  test("Only scouts see the tools", () => {
    const { registry } = setup();
    const names = (role: SessionRole) => registry.list(role).map((t) => t.name);
    expect(names("scout").toSorted()).toEqual([...READ_TOOLS, ...SCOUT_TOOLS].toSorted());
    expect(names("shaping").some((n) => SCOUT_TOOLS.includes(n))).toBe(false);
  });

  test("only an open survey allows the scout tools", () => {
    expect(allowedSurveyTools("open")).toEqual(SCOUT_TOOLS);
    for (const state of ["submitted", "abandoned", undefined] as const) {
      expect(allowedSurveyTools(state)).toEqual([]);
    }
  });

  test("Another role cannot call them", async () => {
    const s = setup();
    for (const role of ["shaping", "main"] as const) {
      for (const name of SCOUT_TOOLS) {
        expect((await s.call(name, VALID_ARGS[name], bind(role))).outcome).toBe("unavailable");
      }
    }
    expect(s.writes()).toBe(0);
  });

  test("Tools refused after submission", async () => {
    const s = setup("submitted");
    for (const name of SCOUT_TOOLS) {
      expect(await s.call(name, VALID_ARGS[name])).toEqual({
        outcome: "refused",
        message: "the survey is submitted",
      });
    }
    expect(s.writes()).toBe(0);
  });

  test("Scout without a survey", async () => {
    const s = setup("none");
    expect(await s.call("submit_scout_result", VALID_ARGS.submit_scout_result)).toEqual({
      outcome: "refused",
      message: "this session has no survey",
    });
    expect(s.writes()).toBe(0);
  });

  test("Abandoned survey is closed", async () => {
    const s = setup("abandoned");
    for (const name of SCOUT_TOOLS) {
      expect(await s.call(name, VALID_ARGS[name])).toEqual({
        outcome: "refused",
        message: "the survey is closed",
      });
    }
  });

  test("Survey closed after the check", async () => {
    const s = setup();
    s.ports.refuseNext("submit", domainError("survey-closed", "the survey is closed"));
    expect(await s.call("submit_scout_result", VALID_ARGS.submit_scout_result)).toMatchObject({
      outcome: "failed",
      code: "survey-closed",
    });
  });

  test("Scout of a change", async () => {
    const s = setup();
    const r = await s.call(
      "record_scout_findings",
      VALID_ARGS.record_scout_findings,
      bind("scout", { kind: "change", id: CH }),
    );
    expect(r).toEqual({ outcome: "ok", data: { recorded: [0], rejected: [] } });
  });
});

describe("record_scout_findings", () => {
  test("Mixed batch through the tool", async () => {
    const s = setup();
    const r = await s.call("record_scout_findings", { findings: [finding(), finding("   ")] });
    expect(r).toEqual({
      outcome: "ok",
      data: {
        recorded: [0],
        rejected: [{ index: 1, issues: [{ path: "text", message: "must not be blank" }] }],
      },
    });
  });

  test("Malformed findings", async () => {
    const s = setup();
    const bad = [
      { findings: [] },
      { findings: [{ ...finding(), files: [] }] },
      { findings: [finding("x".repeat(2001))] },
    ];
    for (const args of bad)
      expect((await s.call("record_scout_findings", args)).outcome).toBe("invalid");
    expect(s.writes()).toBe(0);
  });

  test("Scope keys are rejected", async () => {
    const s = setup();
    const r = await s.call("record_scout_findings", {
      ...VALID_ARGS.record_scout_findings,
      projectId: "p2",
    });
    expect(r.outcome).toBe("invalid");
  });
});

describe("submit_scout_result", () => {
  test("Result submitted", async () => {
    const s = setup();
    await s.call("record_scout_findings", { findings: [finding(), finding("second")] });
    const r = await s.call("submit_scout_result", {
      summary: "three callers",
      openPoints: ["who owns it?"],
    });
    expect(r).toEqual({ outcome: "ok", data: { surveyId: TASK, findings: 2 } });
    expect(s.ports.calls.submits).toEqual([
      { taskId: TASK, summary: "three callers", openPoints: ["who owns it?"] },
    ]);
  });

  test("Blank summary through the tool", async () => {
    const s = setup();
    const r = await s.call("submit_scout_result", { summary: "   ", openPoints: [] });
    expect(r).toMatchObject({ outcome: "failed", code: "invalid-result" });
    expect(JSON.stringify(r)).toContain("summary");
  });

  test("No outcome can be given", async () => {
    const s = setup();
    const r = await s.call("submit_scout_result", {
      summary: "x",
      openPoints: [],
      outcome: "clean",
    });
    expect(r.outcome).toBe("invalid");
    expect(s.writes()).toBe(0);
  });

  test("Multi-line open points are invalid", async () => {
    const s = setup();
    const r = await s.call("submit_scout_result", { summary: "x", openPoints: ["a\nb"] });
    expect(r.outcome).toBe("invalid");
  });
});

describe("scout evidence caps", () => {
  const withEvidence = (e: Record<string, unknown>) => ({
    findings: [{ ...finding(), evidence: [e] }],
  });
  const cmd = (n: number) => ({ kind: "command", command: "ls", output: "x".repeat(n) });
  const link = (n: number) => ({ kind: "link", url: "u".repeat(n) });

  test("command output beyond the domain cap is invalid", async () => {
    const s = setup();
    expect((await s.call("record_scout_findings", withEvidence(cmd(2001)))).outcome).toBe(
      "invalid",
    );
    expect((await s.call("record_scout_findings", withEvidence(cmd(2000)))).outcome).not.toBe(
      "invalid",
    );
  });

  test("link url beyond the domain cap is invalid", async () => {
    const s = setup();
    expect((await s.call("record_scout_findings", withEvidence(link(501)))).outcome).toBe(
      "invalid",
    );
    expect((await s.call("record_scout_findings", withEvidence(link(500)))).outcome).not.toBe(
      "invalid",
    );
  });
});
