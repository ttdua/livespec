import type { SessionId } from "@livespec/contracts";
import { noopLogger, noopTracer, ManualClock } from "@livespec/contracts/fakes";
import {
  createMainAgentTools,
  createToolCalls,
  createToolRegistry,
  type ToolCallResult,
} from "@livespec/mcp";
import { createInMemoryMainAgentPorts, RecordingAuditLog } from "@livespec/mcp/testing";
import { changeQuestionOf } from "../../../../apps/web/src/lib/server/composition/change-agent/question.ts";
import { changeDraftsOf } from "../../../../apps/web/src/lib/server/composition/change-agent/delta.ts";
import { defineGateOf } from "../../../../apps/web/src/lib/server/composition/change-agent/gate.ts";
import { changeStatesOf } from "../../../../apps/web/src/lib/server/composition/change-agent/states.ts";
import { bindingOf, callerOf, type AgentWorld } from "./support.ts";

/** One main agent tool call over the app adapters. */
export function call(
  w: AgentWorld,
  tool: string,
  args: unknown,
  sessionId: SessionId = w.s1,
): Promise<ToolCallResult> {
  const registry = createToolRegistry();
  for (const made of createMainAgentTools({
    ...createInMemoryMainAgentPorts(),
    states: changeStatesOf(w.app),
    drafts: changeDraftsOf(w.app),
    requests: { gate: defineGateOf(w.app), question: changeQuestionOf(w.app) },
  })) {
    registry.register(made);
  }
  const calls = createToolCalls({
    registry,
    audit: new RecordingAuditLog(),
    logger: noopLogger,
    tracer: noopTracer,
    clock: new ManualClock(new Date(0)),
  });
  return calls.call(bindingOf(w.projectId, w.changeId, sessionId), tool, args);
}

export const GATE = { ask: "Approve the spec?", whyNow: "Define is done", ifLater: "It waits" };

/** A complete document and a valid delta of one glossary term. */
export async function writeDrafts(w: AgentWorld): Promise<void> {
  const drafts = changeDraftsOf(w.app);
  const document = await drafts.writeDocument(callerOf(w), { problem: "Bursts", scope: "api" });
  if (!document.ok) throw new Error(document.error.code);
  await addTerm(w, "Burst");
}

export async function addTerm(w: AgentWorld, term: string): Promise<void> {
  const edited = await changeDraftsOf(w.app).editDelta(callerOf(w), [
    { op: "add", kind: "glossary-term", content: { term, definition: `What ${term} means.` } },
  ]);
  if (!edited.ok || edited.value.refused.length > 0) throw new Error("term not added");
}

export async function requestedGate(w: AgentWorld, sessionId?: SessionId) {
  const result = await call(w, "request_gate", GATE, sessionId);
  if (result.outcome !== "ok") throw new Error(JSON.stringify(result));
  return JSON.parse(JSON.stringify(result.data)) as { requestId: string; round: number };
}
