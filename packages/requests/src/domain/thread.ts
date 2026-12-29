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

const messagePosted = (r: Request, author: "user" | "agent", f: Facts) =>
  makeEvent(f, r, "request.message-posted", { requestId: r.id, author });

/**
 * The user's message: stored in the thread and sent as one `instruction` Input.
 * The Input key is `request:<id>:msg`; the service appends `:<seq>` once it has
 * the stored message. Request state, round and revision stay unchanged.
 */
export function decideDiscuss(r: Request, text: string, f: Facts): Decision {
  if (text.trim() === "") return refuse("invalid-answer", "a message needs text");
  const open = requireOpen(r);
  if (!open.ok) return open;
  return ok({
    ...unchanged(r),
    message: { author: "user", text, at: f.now },
    inputs: [{ class: "instruction", key: `request:${r.id}:msg`, text }],
    events: [messagePosted(r, "user", f)],
  });
}

/**
 * The reply of `holder`, the session that holds the asker's role now; stored in the thread, with no
 * Input. Refusal order: invalid-answer, request-closed, not-the-asker.
 */
export function decideReply(
  r: Request,
  sessionId: SessionId,
  text: string,
  holder: SessionId | undefined,
  f: Facts,
): Decision {
  if (text.trim() === "") return refuse("invalid-answer", "a message needs text");
  const open = requireOpen(r);
  if (!open.ok) return open;
  if (sessionId !== holder) {
    return refuse("not-the-asker", "only the asking session replies");
  }
  return ok({
    ...unchanged(r),
    message: { author: "agent", text, at: f.now },
    events: [messagePosted(r, "agent", f)],
  });
}
