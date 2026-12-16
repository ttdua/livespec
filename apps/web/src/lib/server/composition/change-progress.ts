import type { sqliteChangeRepositories } from "@livespec/changes";
import type { SessionPoolDeps } from "@livespec/session-pool/server";
import type { Clock, TimelineEvent } from "@livespec/contracts";
import type { FactRepository } from "@livespec/usage";

type ChangeProgress = SessionPoolDeps["progress"];
type ChangeReads = Pick<ReturnType<typeof sqliteChangeRepositories>, "get">;

/** Reads a change's current phase and its attempt and review outcomes for effort re-decisions. */
export function changeProgressOf(d: {
  changes: ChangeReads;
  facts: Pick<FactRepository, "list">;
  clock: Pick<Clock, "now">;
}): ChangeProgress {
  return {
    async phase(changeId) {
      const change = await d.changes.get(changeId);
      return change?.state.stage === "started" ? change.state.phase.kind : undefined;
    },
    async outcomes(changeId, since, limit) {
      const facts = await d.facts.list({
        from: since,
        to: new Date(d.clock.now().getTime() + 1),
        changeId,
      });
      const events: TimelineEvent[] = [
        ...facts.attempts.map((a) => ({
          at: a.at,
          type: "attempt" as const,
          round: a.round,
          outcome: a.outcome,
        })),
        ...facts.reviews.map((r) => ({
          at: r.at,
          type: "review" as const,
          round: r.round,
          findings: r.findings,
        })),
      ].toSorted((x, y) => x.at.getTime() - y.at.getTime());
      return { events: events.slice(-limit), truncated: events.length > limit };
    },
  };
}
