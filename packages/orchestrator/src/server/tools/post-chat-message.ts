import { domainError, err, idOf, ok } from "@livespec/contracts";
import { defineTool, type AnyTool } from "@livespec/mcp";
import { formatReference } from "@livespec/references";
import * as v from "valibot";
import type { ChatMessage, ChatThread } from "../../domain/message.ts";
import { parseTarget } from "../../domain/target.ts";
import type { OrchestratorDeps } from "../deps.ts";
import { postOrchestratorMessage } from "../post.ts";

// Field limits live in the message domain, which names each wrong field; the schema only types them.
const args = v.strictObject({
  text: v.string(),
  widgets: v.optional(v.array(v.string())),
  replyTo: v.optional(v.string()),
  thread: v.optional(v.string()),
});

function threadOf(text: string): ChatThread | undefined {
  const parsed = parseTarget(text);
  if (parsed === undefined) return undefined;
  return parsed.kind === "change"
    ? { kind: "change", id: idOf("change", parsed.id) }
    : { kind: "shaping", id: idOf("shaping", parsed.id) };
}

/** The message as the tool returns it. */
export function messageView(m: ChatMessage) {
  return {
    id: m.id,
    author: m.author,
    text: m.text,
    at: m.at.toISOString(),
    widgets: m.widgets.map(formatReference),
    ...(m.thread === undefined ? {} : { thread: m.thread }),
    ...(m.replyTo === undefined ? {} : { replyTo: m.replyTo }),
  };
}

export function postChatMessageTool(deps: OrchestratorDeps): AnyTool {
  return defineTool({
    name: "post_chat_message",
    description:
      "Write a message to the user, with optional widgets (reference texts), a reply target and a thread (a change or Shaping reference). Never for routine progress.",
    roles: ["orchestrator"],
    args,
    async run(ctx, a) {
      const thread = a.thread === undefined ? undefined : threadOf(a.thread);
      if (a.thread !== undefined && thread === undefined) {
        return err(
          domainError("invalid-message", "thread must be a change or Shaping reference", {
            issue: "thread",
          }),
        );
      }
      // The task id (epoch:conversation:tool task) is stable across a replay and across a recreated pi file.
      const posted = await postOrchestratorMessage(deps, {
        projectId: ctx.binding.projectId,
        text: a.text,
        key: `orch:${ctx.binding.taskId}`,
        ...(a.widgets === undefined ? {} : { widgets: a.widgets }),
        ...(a.replyTo === undefined ? {} : { replyTo: a.replyTo }),
        ...(thread === undefined ? {} : { thread }),
      });
      return posted.ok ? ok(messageView(posted.value)) : posted;
    },
  });
}
