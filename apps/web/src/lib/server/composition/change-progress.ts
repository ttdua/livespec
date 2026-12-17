import type { sqliteChangeRepositories } from "@livespec/changes";
import type { ChangeProgress } from "@livespec/session-pool/server";
import type { TimelineEvent } from "@livespec/contracts";
import type { FactRepository } from "@livespec/usage";

type ChangeReads = Pick<ReturnType<typeof sqliteChangeRepositories>, "get">;

/** Reads a change's current phase and its attempt and review outcomes for effort re-decisions. */
export function changeProgressOf(d: {
  changes: ChangeReads;
  facts: Pick<FactRepository, "attemptsOfChange" | "reviewsOfChange">;
}): ChangeProgress {
  return {
    async phase(changeId) {
      const change = await d.changes.get(changeId);
      return change?.state.stage === "started" ? change.state.phase.kind : undefined;
    },
    async outcomes(changeId, since, limit) {
      const [attempts, reviews] = await Promise.all([
        d.facts.attemptsOfChange(changeId, since, limit),
        d.facts.reviewsOfChange(changeId, since, limit),
      ]);
      const events: TimelineEvent[] = [
        ...attempts.attempts.map((a) => ({
          at: a.at,
          type: "attempt" as const,
          round: a.round,
          outcome: a.outcome,
        })),
        ...reviews.reviews.map((r) => ({
          at: r.at,
          type: "review" as const,
          round: r.round,
          findings: r.findings,
        })),
      ].toSorted((x, y) => x.at.getTime() - y.at.getTime());
      return {
        events: events.slice(-limit),
        truncated: attempts.truncated || reviews.truncated || events.length > limit,
      };
    },
  };
}
