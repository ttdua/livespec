import type { RequestView } from "@livespec/requests";
import { itemVersion } from "#lib/features/dialogs/domain.ts";
import { phaseLabel } from "#lib/shared/domain/phase-label.ts";
import { answerMode } from "./answer-mode.ts";
import { relatedGroups } from "./related.ts";
import { requestVersion } from "./request-version.ts";
import { earlierRounds } from "./rounds.ts";
import { namedReference, shownEvidence } from "./shown-reference.ts";
import type { DiscussionView, RequestDialogView, RequestHeader } from "./types.ts";

function phaseText({ phaseId, iteration = 1 }: RequestView["origin"]): string | undefined {
  if (phaseId === undefined) return undefined;
  return iteration > 1 ? `${phaseLabel(phaseId)} (${iteration})` : phaseLabel(phaseId);
}

function header(r: RequestView): RequestHeader {
  const { subject, origin } = r;
  const phase = phaseText(origin);
  const { unitId } = origin;
  return {
    subject:
      subject.kind === "change"
        ? namedReference("change", subject.changeId)
        : namedReference("shaping", subject.shapingId),
    ...(phase === undefined ? {} : { phase }),
    ...(unitId === undefined ? {} : { unit: namedReference("unit", unitId) }),
    ...(origin.attempt === undefined ? {} : { attempt: origin.attempt }),
    ...(origin.sessionId === undefined ? {} : { sessionId: origin.sessionId }),
    openedAt: r.openedAt.toISOString(),
    blocking: r.content.ifNotAnswered.blocking,
  };
}

/** Everything the dialog of a request shows but its discussion. */
export function requestDialogView(
  r: RequestView,
  digest: (s: string) => string,
  progress = "",
): RequestDialogView {
  const earlier = earlierRounds(r);
  return {
    id: r.id,
    projectId: r.projectId,
    kind: r.kind,
    version: itemVersion(requestVersion(r, digest, progress)),
    contentVersion: r.contentVersion,
    header: header(r),
    ask: r.content.ask,
    whyNow: r.content.whyNow,
    evidence: shownEvidence(r.content.evidence),
    claims: r.claims.map((c) => ({
      text: c.text,
      supported: c.support === "supported",
      evidence: shownEvidence(c.evidence),
    })),
    onLater: r.content.ifNotAnswered.onLater,
    answer: answerMode(r),
    earlier,
    groups: relatedGroups(r, earlier),
  };
}

export const discussionView = (r: RequestView): DiscussionView => ({
  version: String(r.thread.length),
  messages: r.thread.map(({ seq, author, text, at }) => ({
    seq,
    author: author === "user" ? "you" : "agent",
    text,
    at: at.toISOString(),
  })),
});
