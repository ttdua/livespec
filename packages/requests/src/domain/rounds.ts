import { ok, type SessionId } from "@livespec/contracts";
import { commentLines } from "./comments.ts";
import {
  DISCUSSION_KEY_PREFIX,
  advance,
  makeEvent,
  refuse,
  requireOpen,
  triggerOf,
  unchanged,
  type Decision,
  type Facts,
} from "./decision.ts";
import { requestTrigger } from "./milestone.ts";
import type { InlineComment, Request } from "./request.ts";
import type { NewRequestValid } from "./validate-request.ts";

export type ChangesInput = Readonly<{
  notes: string;
  comments?: readonly InlineComment[];
  contentVersion: string;
}>;

/**
 * Refusal order: invalid-answer, request-closed, awaiting-revision, no-asker, stale.
 * A Shaping review needs no asker and is closed by it; every other request awaits a revision.
 */
export function decideRequestChanges(
  r: Request,
  input: ChangesInput,
  ctx: Readonly<{ contentVersion: string }>,
  f: Facts,
): Decision {
  if (input.notes.trim() === "") return refuse("invalid-answer", "changes need notes");
  const open = requireOpen(r);
  if (!open.ok) return open;
  if (open.value.awaitingRevision) {
    return refuse("awaiting-revision", "the request awaits a revision");
  }
  const closes = r.kind === "shaping-review";
  if (!closes && r.asker === undefined) {
    return refuse("no-asker", "no asking session can revise it");
  }
  if (input.contentVersion !== ctx.contentVersion) {
    return refuse("stale", "the request changed since it was read");
  }
  const comments = input.comments ?? [];
  const request = advance(r, {
    state: closes
      ? { stage: "changes-requested", at: f.now }
      : { stage: "open", awaitingRevision: true },
  });
  return ok({
    request,
    rounds: [
      {
        round: r.round,
        content: r.content,
        outcome: "changes-requested",
        notes: input.notes,
        comments,
        at: f.now,
      },
    ],
    events: [
      makeEvent(f, request, "request.changes-requested", { requestId: r.id, round: r.round }),
    ],
    inputs: [
      {
        class: "answer",
        key: `${DISCUSSION_KEY_PREFIX}${r.id}:round:${r.round}`,
        text: [`Changes requested: ${input.notes}`, ...commentLines(comments)].join("\n"),
        ...triggerOf(requestTrigger(r, r.round, "changes-requested")),
      },
    ],
    clearDraft: true,
  });
}

export type Reviser = Readonly<{ sessionId?: SessionId; application?: true }>;

const mayRevise = (by: Reviser, holder: SessionId | undefined): boolean =>
  by.application === true || (holder !== undefined && by.sessionId === holder);

/**
 * The application or `holder`, the session that holds the asker's role now, revises; an awaiting
 * request starts the next round. The request keeps its asker. Refusal order: request-closed,
 * not-the-asker.
 */
export function decideRevise(
  r: Request,
  valid: NewRequestValid,
  by: Reviser,
  holder: SessionId | undefined,
  f: Facts,
): Decision {
  const open = requireOpen(r);
  if (!open.ok) return open;
  if (!mayRevise(by, holder)) return refuse("not-the-asker", "only the asking session revises");
  const round = open.value.awaitingRevision ? r.round + 1 : r.round;
  const request = advance(r, {
    content: valid.content,
    state: { stage: "open", awaitingRevision: false },
    round,
    revision: r.revision + 1,
  });
  return ok({
    ...unchanged(request),
    request,
    rounds: [{ round, content: valid.content, outcome: "open" }],
    events: [
      makeEvent(f, request, "request.revised", {
        requestId: r.id,
        round,
        revision: request.revision,
      }),
    ],
  });
}

/** Withdrawal of a closed request is a no-op. */
export function decideWithdraw(r: Request, reason: string, f: Facts): Decision {
  if (r.state.stage !== "open") return ok(unchanged(r));
  const request = advance(r, { state: { stage: "withdrawn", reason, at: f.now } });
  return ok({
    ...unchanged(request),
    request,
    rounds: r.state.awaitingRevision
      ? []
      : [{ round: r.round, content: r.content, outcome: "withdrawn", at: f.now }],
    events: [makeEvent(f, request, "request.withdrawn", { requestId: r.id })],
  });
}
