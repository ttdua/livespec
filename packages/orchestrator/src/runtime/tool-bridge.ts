import type { ToolExecutionResult, ToolRegistration } from "@earendil-works/pi-durable";
import { idOf, type ProjectId } from "@livespec/contracts";
import {
  failureText,
  type ListedTool,
  type SessionBinding,
  type ToolCallResult,
  type ToolCalls,
  type ToolRegistry,
} from "@livespec/mcp";
import { ProjectDoc, taskScope } from "./project-doc.ts";

/** The binding of an orchestrator tool call: the project as subject, the pi-durable tool task, scoped by the file epoch, as task id. */
export function orchestratorBinding(projectId: ProjectId, taskId: string): SessionBinding {
  return {
    sessionId: idOf("session", `orchestrator:${projectId}`),
    projectId,
    subject: { kind: "project", id: projectId },
    role: "orchestrator",
    taskId,
  };
}

// lib.d.ts types JSON.stringify as string, but it returns undefined for undefined.
const jsonText = (data: unknown): string => {
  const encoded: unknown = JSON.stringify(data);
  return typeof encoded === "string" ? encoded : "null";
};

const text = (value: string, isError: boolean): ToolExecutionResult => ({
  output: [{ type: "text", text: value }],
  isError,
});

/** The model sees the texts an MCP client would (`toCallToolResult` in `@livespec/mcp`). */
export function toToolResult(result: ToolCallResult): ToolExecutionResult {
  if (result.outcome === "ok") return text(jsonText(result.data), false);
  if (result.outcome === "invalid") {
    const issues = result.issues.map((i) =>
      i.path === "" ? i.message : `${i.path}: ${i.message}`,
    );
    return text(`invalid: ${issues.join("; ")}`, true);
  }
  if (result.outcome === "failed") return text(failureText(result), true);
  return text(`${result.outcome}: ${result.message}`, true);
}

function bridgeTool(listed: ListedTool, calls: ToolCalls): ToolRegistration {
  return {
    name: listed.name,
    description: listed.description,
    parameters: listed.inputSchema,
    replay: "safe",
    async execute(args, api, context) {
      const project = await api.snapshot(ProjectDoc, api.conversationId, context);
      if (project === undefined || project.projectId === "") {
        return toToolResult({ outcome: "unavailable", message: "conversation has no project" });
      }
      const taskId = taskScope(project.epoch, api.conversationId, api.taskId);
      const binding = orchestratorBinding(idOf("project", project.projectId), taskId);
      return toToolResult(await calls.call(binding, listed.name, args));
    },
  };
}

/**
 * One pi-durable tool per registry tool listed for role `orchestrator`. Each call goes through
 * `ToolCalls.call` with the project's orchestrator binding, so validation, checks, tracing and
 * audit are those of an MCP call. Every tool is idempotent by key, hence `replay: "safe"`.
 */
export function bridgeTools(deps: {
  registry: ToolRegistry;
  calls: ToolCalls;
}): readonly ToolRegistration[] {
  return deps.registry.list("orchestrator").map((listed) => bridgeTool(listed, deps.calls));
}
