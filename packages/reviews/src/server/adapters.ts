import type { ChangeId, PhaseKind, UnitId } from "@livespec/contracts";
import { evaluatePhase } from "../domain/clean.ts";
import type { ReviewIssue } from "../domain/errors.ts";
import type { Finding } from "../domain/finding.ts";
import type { Round } from "../domain/round.ts";
import { readRepo, type ReviewsDb, type ReviewsServiceDeps, type ReviewsUnit } from "./deps.ts";
import type { ReviewRepository } from "./ports.ts";
import type { Kysely } from "kysely";

/** Structural match of `changes`' `PhaseExitCheck`. */
export type ReviewsExitCheck = {
  issues(input: {
    change: { id: ChangeId };
    phase: { id: string; kind: PhaseKind; checks: readonly string[] };
    iteration: number;
  }): Promise<readonly ReviewIssue[]>;
};

/** Structural match of `requests`' `ReviewFindings`. */
export type ReviewsFindingsReport = {
  ofPhase(q: {
    changeId: ChangeId;
    phaseId: string;
    iteration: number;
    review: "spec" | "plan";
  }): Promise<{
    ran: boolean;
    findings: {
      id: string;
      title: string;
      severity: string;
      disposition?: string;
      open: boolean;
    }[];
  }>;
};

/** Structural match of `units`' `UnitReviews`. */
export type ReviewsUnitReviews = {
  ofChange(
    id: ChangeId,
  ): Promise<ReadonlyMap<UnitId, { latestClean: boolean | undefined; openFindings: number }>>;
};

const isOpen = (f: Finding): boolean => f.disposition === undefined;

export function exitCheck(deps: ReviewsServiceDeps): ReviewsExitCheck {
  return {
    issues: ({ change, phase, iteration }) =>
      deps.tracer.span(
        "reviews.exitCheck",
        async () => {
          const repo = readRepo(deps);
          const [rounds, findings] = await Promise.all([
            repo.roundsOfChange(change.id),
            repo.findingsOfChange(change.id),
          ]);
          const head = phase.checks.includes("review-clean")
            ? await deps.heads.head(change.id)
            : "";
          return evaluatePhase({ phase, iteration, rounds, findings, head });
        },
        { "change.id": change.id },
      ),
  };
}

/** The report of a phase's rounds and findings, read through `repo`. */
async function reportOfPhase(repo: ReviewRepository, q: { changeId: ChangeId; phaseId: string }) {
  const rounds = (await repo.roundsOfChange(q.changeId)).filter((r) => r.phaseId === q.phaseId);
  const ids = new Set<string>(rounds.map((r) => r.id));
  const all = rounds.length === 0 ? [] : await repo.findingsOfChange(q.changeId);
  const reported = all
    .filter((f) => ids.has(f.roundId))
    .map((f) => ({
      id: f.id,
      title: f.title,
      severity: f.severity,
      ...(f.disposition === undefined ? {} : { disposition: f.disposition.kind }),
      open: isOpen(f),
    }));
  const running = rounds
    .filter((r) => r.state === "open")
    .map((r) => ({
      id: `round:${r.id}`,
      title: "Review in progress",
      severity: "major",
      open: true,
    }));
  const reviewed = rounds.some((r) => r.state !== "cancelled") || reported.length > 0;
  return { ran: reviewed, findings: [...reported, ...running] };
}

/** The report of a phase's findings as a caller's unit sees them. */
export function findingsReportInUnit(
  deps: Pick<ReviewsServiceDeps, "repos">,
  unit: ReviewsUnit,
  q: { changeId: ChangeId; phaseId: string },
): Promise<Awaited<ReturnType<typeof reportOfPhase>>> {
  const trx: Kysely<ReviewsDb> = unit.trx;
  return reportOfPhase(deps.repos(trx), q);
}

export function reviewFindings(deps: ReviewsServiceDeps): ReviewsFindingsReport {
  return {
    ofPhase: (q) =>
      deps.tracer.span("reviews.ofPhase", () => reportOfPhase(readRepo(deps), q), {
        "change.id": q.changeId,
      }),
  };
}

type UnitState = { latest?: Round; open: Set<string> };

function stateOf(states: Map<UnitId, UnitState>, unitId: UnitId): UnitState {
  const known = states.get(unitId);
  if (known !== undefined) return known;
  const fresh: UnitState = { open: new Set() };
  states.set(unitId, fresh);
  return fresh;
}

export function unitReviews(deps: ReviewsServiceDeps): ReviewsUnitReviews {
  return {
    ofChange: (changeId) =>
      deps.tracer.span(
        "reviews.unitReviews",
        async () => {
          const repo = readRepo(deps);
          const rounds = await repo.roundsOfChange(changeId);
          const findings = rounds.length === 0 ? [] : await repo.findingsOfChange(changeId);
          const states = new Map<UnitId, UnitState>();
          const unitOf = new Map<string, UnitId>();
          for (const round of rounds) {
            if (round.subject.kind !== "unit") continue;
            const state = stateOf(states, round.subject.unitId);
            if (round.state !== "cancelled") state.latest = round;
            unitOf.set(round.id, round.subject.unitId);
          }
          for (const f of findings) {
            const own = unitOf.get(f.roundId);
            if (own !== undefined && isOpen(f)) stateOf(states, own).open.add(f.id);
            if (f.route.kind !== "reopen-unit") continue;
            const routed = stateOf(states, f.route.unitId);
            if (isOpen(f)) routed.open.add(f.id);
          }
          return new Map(
            [...states].map(([unitId, s]) => {
              const latest = s.latest;
              const clean =
                latest === undefined
                  ? undefined
                  : latest.state === "completed" &&
                    !findings.some((f) => f.roundId === latest.id && isOpen(f));
              return [unitId, { latestClean: clean, openFindings: s.open.size }] as const;
            }),
          );
        },
        { "change.id": changeId },
      ),
  };
}
