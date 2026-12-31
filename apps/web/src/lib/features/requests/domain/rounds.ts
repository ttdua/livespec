import type { RequestRound, RequestView } from "@livespec/requests";
import { optionViews } from "./answer-mode.ts";
import { shownEvidence } from "./shown-reference.ts";
import type { EarlierRound, RoundOutcome } from "./types.ts";

type ClosedRound = RequestRound & { readonly outcome: RoundOutcome["kind"] };

const isClosed = (round: RequestRound): round is ClosedRound => round.outcome !== "open";

/** The rounds before the current one, oldest first. */
export const earlierRounds = (r: RequestView): readonly EarlierRound[] =>
  r.rounds
    .filter(isClosed)
    .filter((round) => round.round < r.round)
    .toSorted((a, b) => a.round - b.round)
    .map(({ round, content, outcome, notes, comments }) => ({
      round,
      ask: content.ask,
      whyNow: content.whyNow,
      evidence: shownEvidence(content.evidence),
      options: optionViews(content.options),
      outcome: { kind: outcome, notes: notes ?? "", comments: comments ?? [] },
    }));
