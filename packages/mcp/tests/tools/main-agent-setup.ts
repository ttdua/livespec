import { idOf, type SessionRole } from "@livespec/contracts";
import { ManualClock } from "@livespec/contracts/fakes";
import type { SessionBinding } from "../../src/domain/binding.ts";
import type { ChangeToolState, MainAgentTool } from "../../src/domain/change-tools.ts";
import type { ReferenceReader } from "../../src/ports.ts";
import { createToolRegistry } from "../../src/services/registry.ts";
import { createToolCalls } from "../../src/services/tool-calls.ts";
import { createMainAgentTools } from "../../src/tools/main-agent.ts";
import { createShapingAgentTools } from "../../src/tools/shaping-agent.ts";
import { createSharedReadTools } from "../../src/tools/shared-read.ts";
import { createInMemoryMainAgentPorts } from "../testing/change-ports.ts";
import { fakeProjectForge } from "../testing/project-forge.ts";
import { RecordingAuditLog } from "../testing/recording-audit-log.ts";
import { recordingLogger, recordingTracer } from "../testing/recording.ts";
import { createInMemoryShapingAgentPorts } from "../testing/shaping-ports.ts";
import { InMemoryStatusReader } from "../testing/status-reader.ts";

export const C1 = idOf("change", "c1");
export const SH = idOf("shaping", "sh1");
export const S1 = idOf("session", "s1");
export const P1 = idOf("project", "p1");

export const CALLER = { sessionId: S1, projectId: P1, changeId: C1 };

export const mainBinding: SessionBinding = {
  sessionId: S1,
  projectId: P1,
  subject: { kind: "change", id: C1 },
  role: "main",
  taskId: "change:c1",
};

export const shapingBinding: SessionBinding = {
  sessionId: S1,
  projectId: P1,
  subject: { kind: "shaping", id: SH },
  role: "shaping",
  taskId: "shaping:sh1",
};

type Started = Extract<ChangeToolState, { stage: "started" }>;

export const running = (over: Partial<Started> = {}): Started => ({
  stage: "started",
  paused: false,
  phase: { id: "define", kind: "specify", iteration: 1, gate: "human" },
  gateApproved: false,
  ...over,
});

export const VALID_ARGS: Record<MainAgentTool, Record<string, unknown>> = {
  write_change_document: { problem: "Burst traffic" },
  edit_spec_delta: { operations: [{ op: "remove", item: "d-1" }] },
  write_plan: {
    units: [
      {
        name: "form",
        covers: ["r1"],
        scenarios: [{ requirement: "r1", name: "Over cap" }],
        files: ["src/form.ts"],
        depends: [],
        verify: "bun test",
        difficulty: "low",
      },
    ],
  },
  next_phase: {},
  return_to_phase: { phase: "define", reason: "the spec misses a case" },
  request_gate: {
    ask: "Approve the spec?",
    whyNow: "it is written",
    ifLater: "I wait",
    claims: [],
    evidence: [],
  },
  ask_question: {
    question: "Which limit?",
    whyNow: "the spec depends on it",
    candidates: [
      { label: "Per address", consequence: "simple" },
      { label: "Per account", consequence: "fair" },
    ],
    evidence: ["ref:requirement/r1@1"],
    ifLater: "I keep writing",
  },
  reply_to_request: { request: "rq-1", text: "The limit is per address." },
  acknowledge_message: { line: "reading it now" },
  report_progress: { text: "wrote the problem", mark: "progress" },
  hand_back_message: { message: "msg-4", reason: "needs a new change" },
};

const noReferences: ReferenceReader = {
  search: async () => [],
  resolve: async () => ({ status: "missing", referencedVersion: 1 }),
};

export function setup(state: ChangeToolState = running()) {
  const ports = createInMemoryMainAgentPorts();
  ports.setState(C1, state);
  const shaping = createInMemoryShapingAgentPorts();
  shaping.setState(SH, { stage: "active", inReview: false });
  const registry = createToolRegistry();
  const shared = createSharedReadTools({
    status: new InMemoryStatusReader(),
    references: noReferences,
    projectForge: fakeProjectForge({}),
  });
  const tools = [...shared, ...createShapingAgentTools(shaping), ...createMainAgentTools(ports)];
  for (const tool of tools) registry.register(tool);
  const calls = createToolCalls({
    registry,
    audit: new RecordingAuditLog(),
    logger: recordingLogger(),
    tracer: recordingTracer(),
    clock: new ManualClock(new Date(0)),
  });
  const call = (name: string, args: unknown, binding = mainBinding) =>
    calls.call(binding, name, args);
  const writes = () => Object.values(ports.calls).reduce((sum, list) => sum + list.length, 0);
  const listed = (role: SessionRole) => registry.list(role).map((tool) => tool.name);
  return { ports, shaping, registry, call, writes, listed };
}
