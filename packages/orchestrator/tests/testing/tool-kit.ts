import type { ProjectId } from "@livespec/contracts";
import { createToolCalls, createToolRegistry } from "@livespec/mcp";
import { RecordingAuditLog } from "@livespec/mcp/testing";
import { orchestratorBinding } from "../../src/runtime/tool-bridge.ts";
import { createOrchestratorTools } from "../../src/server/tools/index.ts";
import { P1, setupOrchestrator } from "./testbed.ts";

export { orchestratorBinding };

/** The testbed plus the five orchestrator tools registered and called through `createToolCalls`. */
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
