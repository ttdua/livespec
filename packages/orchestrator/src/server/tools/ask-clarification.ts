import { domainError, err, ok, type DomainError, type Result } from "@livespec/contracts";
import { defineTool, type AnyTool } from "@livespec/mcp";
import * as v from "valibot";
import type { RedirectTarget } from "../../domain/clarification.ts";
import { isQuestion } from "../../domain/message.ts";
import { askClarification } from "../ask-question.ts";
import type { OrchestratorDeps } from "../deps.ts";
import { SHAPING_TITLE_MAX } from "./open-shaping.ts";
import { redirectTargetOf, type NamedTarget } from "./redirect-target.ts";
import { issueList, messageIdArg, text } from "./schemas.ts";

const choice = v.strictObject({
  decision: v.picklist(["attach", "shape", "reply"]),
  target: v.optional(text(400)),
  title: v.optional(text(SHAPING_TITLE_MAX)),
});

const askArgs = v.strictObject({
  messageId: messageIdArg,
  question: text(500),
  choices: v.pipe(v.array(choice), v.minLength(2), v.maxLength(4)),
  issues: v.optional(issueList),
});

/** `attach` names a target, `shape` a target or a title, `reply` neither. */
function namesItsTarget({ decision, target, title }: NamedTarget): boolean {
  if (decision === "attach") return target !== undefined && title === undefined;
  if (decision === "shape") return (target === undefined) !== (title === undefined);
  return target === undefined && title === undefined;
}

function choiceTargets(
  choices: readonly NamedTarget[],
): Result<readonly RedirectTarget[], DomainError<string>> {
  if (!choices.every(namesItsTarget)) {
    return err(
      domainError(
        "invalid-routing",
        "attach takes a target, shape a target or a title, reply none",
      ),
    );
  }
  const targets: RedirectTarget[] = [];
  for (const named of choices) {
    const target = redirectTargetOf(named);
    if (!target.ok) return target;
    targets.push(target.value);
  }
  return ok(targets);
}

export function askClarificationTool(deps: OrchestratorDeps): AnyTool {
  return defineTool({
    name: "ask_clarification",
    description:
      "Ask the user where one unclear message goes, with 2 to 4 choices: attach (target a change), shape (target an open Shaping, or give a title) or reply. The message is routed reply until the user answers.",
    roles: ["orchestrator"],
    args: askArgs,
    async run(ctx, args) {
      const choices = choiceTargets(args.choices);
      if (!choices.ok) return choices;
      const asked = await askClarification(deps, ctx.binding.projectId, {
        messageId: args.messageId,
        question: args.question,
        choices: choices.value,
        ...(args.issues === undefined ? {} : { issues: args.issues }),
      });
      if (!asked.ok) return asked;
      return ok({
        questionId: asked.value.id,
        choices: isQuestion(asked.value) ? asked.value.question.choices : [],
      });
    },
  });
}
