import { domainError, err, ok } from "@livespec/contracts";
import type { Resolver } from "@livespec/di";
import type { ChangeRequests } from "@livespec/mcp";
import { ChangesToken, RequestsToken } from "../tokens.ts";

/**
 * Opens a non-blocking `question` about the change, asked by the calling session from the current
 * phase iteration. A change that is not started or is closed is refused.
 */
export function changeQuestionOf(r: Resolver): ChangeRequests["question"] {
  return async (by, question) => {
    const found = await r.resolve(ChangesToken).get(by.changeId);
    if (!found.ok) return found;
    const { state } = found.value;
    if (state.stage === "closed") return err(domainError("change-closed", "the change is closed"));
    if (state.stage !== "started") {
      return err(domainError("not-started", "the change is not started"));
    }
    const { phaseId, kind, iteration } = state.phase;
    const opened = await r.resolve(RequestsToken).open({
      projectId: by.projectId,
      kind: "question",
      subject: { kind: "change", changeId: by.changeId },
      origin: { phaseId, phaseKind: kind, iteration },
      asker: by.sessionId,
      content: {
        ask: question.ask,
        whyNow: question.whyNow,
        evidence: question.evidence,
        options: question.options,
        ifNotAnswered: { blocking: false, onLater: question.onLater },
      },
    });
    return opened.ok ? ok({ requestId: opened.value.id }) : opened;
  };
}
