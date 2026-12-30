import type { ProgressMark, StepKind, TimelineStep } from "@livespec/changes";
import type { RequestRow } from "@livespec/requests";
import type { RoundView } from "@livespec/reviews";
import { phaseLabel } from "#lib/shared/domain/phase-label.ts";
import { hasDocument, isLatestOfKind, isPhaseStep, type PhaseStep } from "./change-steps.ts";
import { requestRow, withChildren } from "./request-row.ts";
import { reviewRow } from "./review-row.ts";
import { stepKey } from "./row-keys.ts";
import { counted, numbered, rowActor, shortSha } from "./row-parts.ts";
import type { ChangeFacts, TimelineRow, TimelineView } from "./types.ts";
import { unitLines, type UnitWindow } from "./unit-lines.ts";

const TITLES: Readonly<Record<StepKind, string>> = {
  created: "Created",
  "context-amended": "Context amended",
  started: "Started",
  "session-opened": "Session opened",
  "session-replaced": "New session",
  "phase-entered": "Phase entered",
  "phase-returned": "Phase returned",
  "dependency-wait": "Waiting for a dependency",
  paused: "Paused",
  resumed: "Resumed",
  interrupted: "Interrupted",
  "priority-changed": "Priority changed",
  "dependencies-changed": "Dependencies changed",
  "stuck-raised": "Stuck",
  "document-written": "Change document written",
  progress: "Progress",
  abandoned: "Abandoned",
  merged: "Merged",
};

const MARK_TITLES: ReadonlyMap<string, string> = new Map(
  Object.entries({
    progress: "Progress",
    ready: "Ready",
    blocked: "Blocked",
  } satisfies Record<ProgressMark, string>),
);

/** A `progress` step is named by its mark, every other step by its kind. */
function titleOf(step: TimelineStep): string {
  const marked = step.kind === "progress" ? MARK_TITLES.get(step.detail ?? "") : undefined;
  return marked ?? TITLES[step.kind];
}

function noteOf(step: TimelineStep): string | undefined {
  if (step.reason !== undefined) return step.reason;
  if (step.detail === undefined) return undefined;
  if (step.kind === "priority-changed") return step.detail;
  if (step.kind === "stuck-raised") return counted(Number(step.detail), "iteration");
  return step.kind === "merged" ? shortSha(step.detail) : undefined;
}

function phaseOutcome(facts: ChangeFacts, next: PhaseStep | undefined): TimelineRow["outcome"] {
  if (next !== undefined) return next.kind === "phase-returned" ? "returned" : "done";
  const { state } = facts.change;
  if (state.stage !== "closed") return "current";
  return state.outcome.kind === "merged" ? "done" : "stopped";
}

function stepRow(step: TimelineStep): TimelineRow {
  const note = noteOf(step);
  return {
    key: stepKey(step.seq),
    kind: "event",
    title: titleOf(step),
    ...(note === undefined ? {} : { note }),
    actor: rowActor(step.actor),
    at: step.at.toISOString(),
    waiting: false,
    final: true,
    children: [],
    units: [],
  };
}

function phaseRow(facts: ChangeFacts, step: PhaseStep, next: PhaseStep | undefined): TimelineRow {
  const iteration = step.iteration ?? 1;
  const outcome = phaseOutcome(facts, next);
  const documentOpen = hasDocument(step) && isLatestOfKind(facts, step);
  return {
    ...stepRow(step),
    kind: "phase",
    title: numbered(phaseLabel(step.phaseId), iteration),
    iteration,
    ...(outcome === undefined ? {} : { outcome }),
    final: facts.change.state.stage === "closed" || (outcome !== "current" && !documentOpen),
  };
}

type Hosts = Readonly<{
  round: (round: RoundView) => number | undefined;
  request: (request: RequestRow) => number | undefined;
}>;

/** The `seq` of the step each review and request belongs to; the last step when it has no own. */
function hostsOf(facts: ChangeFacts, steps: readonly TimelineStep[]): Hosts {
  const phases = steps.filter(isPhaseStep);
  const last = steps.at(-1)?.seq;
  const seqOf = (phaseId: string, iteration: number): number | undefined =>
    phases.find((p) => p.phaseId === phaseId && (p.iteration ?? 1) === iteration)?.seq ?? last;
  const { state } = facts.change;
  return {
    round: (r) => seqOf(r.phaseId, r.iteration),
    request: ({ origin }) => {
      if (origin.phaseId !== undefined && origin.iteration !== undefined) {
        return seqOf(origin.phaseId, origin.iteration);
      }
      return state.stage === "started" ? seqOf(state.phase.phaseId, state.phase.iteration) : last;
    },
  };
}

/** Change reviews and requests as rows, in the order they were opened. */
function nestedRows(
  facts: ChangeFacts,
  holdsRound: (r: RoundView) => boolean,
  holdsRequest: (r: RequestRow) => boolean,
): readonly TimelineRow[] {
  const unitIds = new Set<string>(facts.units.units.map((u) => u.id));
  const isUnitStep = ({ subject }: RoundView): boolean =>
    subject.kind === "unit" && unitIds.has(subject.unitId);
  return [
    ...facts.rounds
      .filter((r) => !isUnitStep(r) && holdsRound(r))
      .map((r) => ({ openedAt: r.openedAt, row: reviewRow(r, facts.sessions) })),
    ...facts.requests
      .filter(holdsRequest)
      .map((r) => ({ openedAt: r.openedAt, row: requestRow(r) })),
  ]
    .toSorted((a, b) => a.openedAt.getTime() - b.openedAt.getTime())
    .map((nested) => nested.row);
}

/** A phase holds the receipts up to the next phase; the first one also any earlier receipt. */
function receiptSpan(
  step: TimelineStep,
  phases: readonly PhaseStep[],
): Pick<UnitWindow, "from" | "to"> {
  const index = phases.findIndex((p) => p.seq === step.seq);
  if (index === -1) return { from: 0, to: 0 };
  return {
    from: index === 0 ? 0 : step.at.getTime(),
    to: phases[index + 1]?.at.getTime() ?? Number.POSITIVE_INFINITY,
  };
}

/**
 * One row per recorded step, in recorded order, with the reviews, requests and unit steps of its
 * phase iteration. Whatever names no recorded iteration is under the last row.
 */
export function changeRows(facts: ChangeFacts): TimelineView["rows"] {
  const steps = facts.steps.toSorted((a, b) => a.seq - b.seq);
  if (steps.length === 0) {
    return nestedRows(
      facts,
      () => true,
      () => true,
    );
  }
  const phases = steps.filter(isPhaseStep);
  const hosts = hostsOf(facts, steps);
  return steps.map((step) => {
    const row = isPhaseStep(step)
      ? phaseRow(
          facts,
          step,
          phases.find((p) => p.seq > step.seq),
        )
      : stepRow(step);
    const holdsRound = (r: RoundView): boolean => hosts.round(r) === step.seq;
    const children = nestedRows(facts, holdsRound, (r) => hosts.request(r) === step.seq);
    const units = unitLines(facts, {
      ...receiptSpan(step, phases),
      holdsRound,
      isCurrent: row.outcome === "current",
      listsPending: row.outcome === "current" && step.phaseKind === "build",
    });
    return withChildren({ ...row, units }, children);
  });
}
