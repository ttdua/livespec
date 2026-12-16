import { PRIORITIES, domainError, err, idOf, ok, type Async } from "@livespec/contracts";
import type { Change } from "@livespec/changes";
import { defineTool, type AnyTool } from "@livespec/mcp";
import * as v from "valibot";
import { parseTarget } from "../../domain/target.ts";
import type { OrchestratorDeps } from "../deps.ts";
import type { ServiceErrorCode } from "../ports.ts";
import { changeOfProject } from "./change-of-project.ts";
import { userMessage } from "./user-message.ts";

const args = v.strictObject({
  messageId: v.pipe(v.string(), v.minLength(1), v.maxLength(100)),
  action: v.picklist(["start", "pause", "resume", "interrupt", "set-priority"]),
  target: v.pipe(v.string(), v.minLength(1), v.maxLength(400)),
  priority: v.optional(v.picklist(PRIORITIES)),
});
type Args = v.InferOutput<typeof args>;

async function perform(
  deps: OrchestratorDeps,
  change: Change,
  a: Args,
): Async<Change, ServiceErrorCode> {
  if (a.action !== "set-priority") return deps.changes.command(change.id, a.action, "user");
  if (a.priority === undefined) {
    return err(
      domainError("invalid-message", "set-priority needs a priority", { issue: "priority" }),
    );
  }
  return deps.changes.setPriority(change.id, a.priority);
}

export function runUserCommandTool(deps: OrchestratorDeps): AnyTool {
  return defineTool({
    name: "run_user_command",
    description:
      "Perform an action only the user may take on a change (start, pause, resume, interrupt, set-priority), citing the user message that asked for it.",
    roles: ["orchestrator"],
    args,
    async run(ctx, a) {
      const { projectId } = ctx.binding;
      const message = await userMessage(deps, projectId, a.messageId);
      if (!message.ok) return message;
      const target = parseTarget(a.target);
      const found = await changeOfProject(
        deps,
        projectId,
        target?.kind === "change" ? idOf("change", target.id) : undefined,
      );
      if (!found.ok) return found;
      const done = await perform(deps, found.value, a);
      return done.ok ? ok({ changeId: done.value.id, state: done.value.state.stage }) : done;
    },
  });
}
