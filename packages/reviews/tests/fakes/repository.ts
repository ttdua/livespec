import type { ChangeId, FindingId, ReviewId } from "@livespec/contracts";
import type { Finding } from "../../src/domain/finding.ts";
import type { Round, RoundBudget } from "../../src/domain/round.ts";
import type { ReviewRepository } from "../../src/server/ports.ts";

const HANDOFF = ["moved-to-change", "new-change", "needs-shaping"];

function targetOf(f: Finding): string | undefined {
  const d = f.disposition;
  if (d === undefined) return undefined;
  if (d.kind === "moved-to-change" || d.kind === "new-change") return d.changeId;
  if (d.kind === "needs-shaping") return d.shapingId;
  return undefined;
}

const compareIds = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

/** One shared in-memory state; the returned factory ignores its executor. */
export function inMemoryReviewRepositories(): () => ReviewRepository {
  const rounds = new Map<ReviewId, Round>();
  const findings = new Map<FindingId, Finding>();
  const budgets = new Map<string, RoundBudget>();
  const versions = new Map<ChangeId, number>();
  const findingList = (keep: (f: Finding) => boolean) => [...findings.values()].filter(keep);

  const repo: ReviewRepository = {
    async getRound(id) {
      return rounds.get(id);
    },
    async roundsOfChange(changeId) {
      return [...rounds.values()]
        .filter((r) => r.changeId === changeId)
        .toSorted(
          (a, b) =>
            a.openedAt.getTime() - b.openedAt.getTime() ||
            a.number - b.number ||
            compareIds(a.id, b.id),
        );
    },
    async roundsOfSubject(key) {
      return [...rounds.values()]
        .filter(
          (r) =>
            r.changeId === key.changeId &&
            r.phaseId === key.phaseId &&
            (r.subject.kind === "unit" ? r.subject.unitId : undefined) === key.unitId &&
            r.persona === key.persona,
        )
        .toSorted((a, b) => a.number - b.number);
    },
    async getFinding(id) {
      return findings.get(id);
    },
    async findingsOfChange(changeId) {
      return findingList((f) => f.changeId === changeId);
    },
    async findingsOfRounds(ids) {
      return findingList((f) => ids.includes(f.roundId));
    },
    async handedOff(projectId) {
      return findingList((f) => {
        const round = rounds.get(f.roundId);
        return (
          round?.projectId === projectId &&
          f.disposition !== undefined &&
          HANDOFF.includes(f.disposition.kind)
        );
      });
    },
    async incoming(changeId) {
      return findingList(
        (f) =>
          targetOf(f) === changeId &&
          (f.disposition?.kind === "moved-to-change" || f.disposition?.kind === "new-change"),
      );
    },
    async withPendingDecision() {
      return findingList(
        (f) => f.disposition === undefined && f.decisions.some((d) => d.state === "pending"),
      );
    },
    async findingByDecisionRequest(requestId) {
      return findingList((f) => f.decisions.some((d) => d.requestId === requestId))[0];
    },
    async budget(subjectKey) {
      return budgets.get(subjectKey);
    },
    async saveBudget(subjectKey, budget) {
      budgets.set(subjectKey, budget);
    },
    async insertRound(round) {
      rounds.set(round.id, round);
    },
    async updateRound(round) {
      if (rounds.has(round.id)) rounds.set(round.id, round);
    },
    async insertFindings(batch) {
      for (const f of batch) {
        if (!rounds.has(f.roundId)) throw new Error(`review round ${f.roundId} is not stored`);
        findings.set(f.id, f);
      }
    },
    async updateFinding(finding) {
      if (findings.has(finding.id)) findings.set(finding.id, finding);
    },
    async bumpVersion(changeId) {
      const next = (versions.get(changeId) ?? 0) + 1;
      versions.set(changeId, next);
      return next;
    },
    async version(changeId) {
      return versions.get(changeId) ?? 0;
    },
  };
  return () => repo;
}
