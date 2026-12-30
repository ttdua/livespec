import { ok, type Result, type SessionRole } from "@livespec/contracts";
import * as v from "valibot";

import { defineTool, type AnyTool, type ToolContext } from "../domain/tool.ts";
import type { RequestReplies } from "../ports.ts";
import { failed } from "./port-errors.ts";
import { line } from "./schema.ts";

const replyArgs = v.strictObject({
  request: line(1, 200),
  text: v.pipe(v.string(), v.minLength(1), v.maxLength(4000)),
});

/** `reply_to_request` for one role, with that role's state check. */
export function replyTool(
  roles: readonly SessionRole[],
  check: (ctx: ToolContext) => Promise<Result<void, { message: string }>>,
  replies: RequestReplies,
): AnyTool {
  return defineTool({
    name: "reply_to_request",
    description:
      "Reply in the discussion thread of a request you asked, when the user discusses it with you.",
    roles,
    args: replyArgs,
    check,
    async run(ctx, args) {
      const replied = await replies.reply(ctx.binding.sessionId, args.request, args.text);
      return replied.ok ? ok({}) : failed(replied.error);
    },
  });
}
