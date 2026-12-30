import { ok, type SessionId } from "@livespec/contracts";
import {
  makeEvent,
  refuse,
  requireOpen,
  unchanged,
  type Decision,
  type Facts,
} from "./decision.ts";
import type { Request } from "./request.ts";

/** How the key of every Input of a request starts. */
export const DISCUSSION_KEY_PREFIX = "request:";

const messagePosted = (r: Request, author: "user" | "agent", f: Facts) =>
  makeEvent(f, r, "request.message-posted", { requestId: r.id, author });

/**
 * The user's message: stored in the thread and sent as one `instruction` Input, whose text is the
 * message followed by the request it discusses and how to reply. The Input key is
 * `request:<id>:msg`; the service appends `:<seq>` once it has the stored message. Request state, round and revision stay unchanged.
 */
export function decideDiscuss(r: Request, text: string, f: Facts): Decision {
  if (text.trim() === "") return refuse("invalid-answer", "a message needs text");
  const open = requireOpen(r);
  if (!open.ok) return open;
  return ok({
    ...unchanged(r),
    message: { author: "user", text, at: f.now },
    inputs: [
      {
        class: "instruction",
        key: `${DISCUSSION_KEY_PREFIX}${r.id}:msg`,
        text: `${text}\n\n(Discussion of request ${r.id}: "${r.content.ask}". Reply with reply_to_request.)`,
      },
    ],
    events: [messagePosted(r, "user", f)],
  });
}

/**
 * The reply of `recipient`, the session the request's Inputs reach now; stored in the thread, with
 * no Input. Refusal order: invalid-answer, request-closed, not-the-asker.
 */
export function decideReply(
  r: Request,
  sessionId: SessionId,
  text: string,
  recipient: SessionId | undefined,
  f: Facts,
): Decision {
  if (text.trim() === "") return refuse("invalid-answer", "a message needs text");
  const open = requireOpen(r);
  if (!open.ok) return open;
  if (sessionId !== recipient) {
    return refuse("not-the-asker", "only the session that receives the discussion replies");
  }
  return ok({
    ...unchanged(r),
    message: { author: "agent", text, at: f.now },
    events: [messagePosted(r, "agent", f)],
  });
}
