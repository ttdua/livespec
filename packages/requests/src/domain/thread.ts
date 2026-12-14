import { ok, type SessionId } from "@livespec/contracts";
import { refuse, requireOpen, unchanged, type Decision, type Facts } from "./decision.ts";
import type { Request } from "./request.ts";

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
  });
}

/** The asking session's reply; stored in the thread only. */
export function decideReply(r: Request, sessionId: SessionId, text: string, f: Facts): Decision {
  if (text.trim() === "") return refuse("invalid-answer", "a message needs text");
  const open = requireOpen(r);
  if (!open.ok) return open;
  if (r.asker === undefined || r.asker !== sessionId) {
    return refuse("not-the-asker", "only the asking session replies");
  }
  return ok({ ...unchanged(r), message: { author: "agent", text, at: f.now } });
}
