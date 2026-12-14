import type { RequestId } from "@livespec/contracts";
import { makeEvent, type Facts, type Outcome } from "./decision.ts";
import type { Request } from "./request.ts";
import type { NewRequestValid } from "./validate-request.ts";

/** A valid new request is stored open: round 1, revision 1, version 1. */
export function decideOpen(valid: NewRequestValid, id: RequestId, f: Facts): Outcome {
  const request: Request = {
    id,
    projectId: valid.projectId,
    kind: valid.kind,
    subject: valid.subject,
    origin: valid.origin,
    ...(valid.asker === undefined ? {} : { asker: valid.asker }),
    content: valid.content,
    state: { stage: "open", awaitingRevision: false },
    round: 1,
    revision: 1,
    version: 1,
    openedAt: f.now,
  };
  const subject =
    valid.subject.kind === "change"
      ? { changeId: valid.subject.changeId }
      : { shapingId: valid.subject.shapingId };
  return {
    request,
    rounds: [{ round: 1, content: valid.content, outcome: "open" }],
    events: [
      makeEvent(f, request, "request.opened", { requestId: id, kind: valid.kind, ...subject }),
    ],
    inputs: [],
    clearDraft: false,
  };
}
