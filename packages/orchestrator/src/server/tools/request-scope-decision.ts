import { domainError, err, idOf, ok } from "@livespec/contracts";
import type { Change } from "@livespec/changes";
import { defineTool, type AnyTool } from "@livespec/mcp";
import { formatReference } from "@livespec/references";
import * as v from "valibot";
import type { ChatMessage } from "../../domain/message.ts";
import { parseTarget } from "../../domain/target.ts";
import type { OrchestratorDeps } from "../deps.ts";
import { changeOfProject } from "./change-of-project.ts";
import { userMessage } from "./user-message.ts";

const cost = v.pipe(v.string(), v.minLength(1), v.maxLength(1000));
const args = v.strictObject({
  messageId: v.pipe(v.string(), v.minLength(1), v.maxLength(100)),
  target: v.pipe(v.string(), v.minLength(1), v.maxLength(400)),
  ask: cost,
  whyNow: cost,
  amendCost: cost,
  newChangeCost: cost,
});
type Args = v.InferOutput<typeof args>;

const ON_LATER = "The correction waits; the change continues in its current scope.";

type Started = Change & { readonly state: Extract<Change["state"], { stage: "started" }> };
const isStarted = (change: Change): change is Started => change.state.stage === "started";

function requestOf(change: Started, message: ChatMessage, a: Args) {
  const { phase } = change.state;
  return {
    projectId: message.projectId,
    kind: "scope-decision",
    subject: { kind: "change", changeId: change.id },
    origin: { phaseId: phase.phaseId, phaseKind: phase.kind, iteration: phase.iteration },
    content: {
      ask: a.ask,
      whyNow: a.whyNow,
      evidence: [{ kind: "change", id: change.id, version: change.version }, ...message.references],
      options: [
        { id: "amend", label: "Amend this change", consequence: a.amendCost },
        { id: "new-change", label: "Open a new change", consequence: a.newChangeCost },
      ],
      ifNotAnswered: { blocking: false, onLater: ON_LATER },
    },
    key: `scope:${message.projectId}:${message.id}`,
  };
}

export function requestScopeDecisionTool(deps: OrchestratorDeps): AnyTool {
  return defineTool({
    name: "request_scope_decision",
    description:
      "Ask the user to amend a started change or open a new one, with the cost of each option. The user answers in their dialog.",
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
      const change = found.value;
      if (change.state.stage === "closed") {
        return err(domainError("change-closed", `change ${change.id} is closed`));
      }
      if (!isStarted(change)) {
        return err(domainError("not-started", `change ${change.id} is not started`));
      }
      const opened = await deps.requests.open(requestOf(change, message.value, a));
      if (!opened.ok) return opened;
      // Remembered after the open returns: a relay racing the event must check `isOwnRequest` late (Task 6).
      await deps.chat.rememberOwnRequest(opened.value.id);
      return ok({
        requestId: opened.value.id,
        change: formatReference({ kind: "change", id: change.id, version: change.version }),
      });
    },
  });
}
