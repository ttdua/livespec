import { idOf, type ProjectId } from "@livespec/contracts";
import { createToolCalls, createToolRegistry, type SessionBinding } from "@livespec/mcp";
import { RecordingAuditLog } from "@livespec/mcp/testing";
import { createOrchestratorTools } from "../server/tools/index.ts";
import { P1, setupOrchestrator } from "./testbed.ts";

/** The binding the runtime builds for a tool call of project `projectId`. */
export const orchestratorBinding = (projectId: ProjectId, taskId: string): SessionBinding => ({
  sessionId: idOf("session", `orchestrator:${projectId}`),
  projectId,
  subject: { kind: "project", id: projectId },
  role: "orchestrator",
  taskId,
});

/** The testbed plus the four orchestrator tools registered and called through `createToolCalls`. */
export async function setupTools() {
  const s = await setupOrchestrator();
  const audit = new RecordingAuditLog();
  const registry = createToolRegistry();
  for (const tool of createOrchestratorTools(s.deps)) registry.register(tool);
  const calls = createToolCalls({
    registry,
    audit,
    logger: s.logger,
    tracer: s.tracer,
    clock: s.clock,
  });
  return {
    ...s,
    audit,
    registry,
    call: (name: string, args: unknown, projectId: ProjectId = P1, taskId = "t1") =>
      calls.call(orchestratorBinding(projectId, taskId), name, args),
    /** Posts a user message and returns it. */
    async user(text: string, key: string, projectId: ProjectId = P1) {
      const posted = await s.service.postUserMessage({ projectId, text, key });
      if (!posted.ok) throw new Error(`post refused: ${posted.error.code}`);
      return posted.value;
    },
  };
}

export type ToolKit = Awaited<ReturnType<typeof setupTools>>;
