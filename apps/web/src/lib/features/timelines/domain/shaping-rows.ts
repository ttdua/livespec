import type { RequestRow } from "@livespec/requests";
import type { ShapingDetail, ShapingStep, ShapingStepKind } from "@livespec/shapings";
import { requestRow, withChildren } from "./request-row.ts";
import { stepKey } from "./row-keys.ts";
import { counted, numbered, rowActor } from "./row-parts.ts";
import type { TimelineRow } from "./types.ts";

const TITLES: Readonly<Record<ShapingStepKind, string>> = {
  opened: "Opened",
  activated: "Activated",
  "sources-added": "Sources added",
  "related-issues-recorded": "Related issues recorded",
  "findings-recorded": "Findings recorded",
  "brief-submitted": "Brief submitted",
  progress: "Progress",
  "changes-requested": "Changes requested",
  approved: "Approved",
  declined: "Declined",
};

/** What the recorded number of a step counts. */
const COUNTED: Readonly<Partial<Record<ShapingStepKind, string>>> = {
  "sources-added": "source",
  "related-issues-recorded": "issue",
  "findings-recorded": "finding",
};

/** Steps whose `detail` is text to read, not an id. */
const TEXT_KINDS: ReadonlySet<ShapingStepKind> = new Set([
  "progress",
  "changes-requested",
  "declined",
]);

/** The text an actor left with the step: progress, a changes request or a decline reason. */
export const stepText = (step: ShapingStep): string | undefined =>
  TEXT_KINDS.has(step.kind) ? step.detail : undefined;

function noteOf(step: ShapingStep): string | undefined {
  const noun = COUNTED[step.kind];
  if (noun === undefined || step.detail === undefined) return stepText(step);
  return counted(Number(step.detail), noun);
}

const isRound = (step: ShapingStep): boolean =>
  step.kind === "brief-submitted" || step.kind === "changes-requested";

/** The step submitted the brief that is stored now. */
export const isLatestBrief = (steps: readonly ShapingStep[], step: ShapingStep): boolean =>
  step.kind === "brief-submitted" &&
  !steps.some((s) => s.kind === "brief-submitted" && s.seq > step.seq);

function stepRow(
  detail: ShapingDetail,
  steps: readonly ShapingStep[],
  step: ShapingStep,
): TimelineRow {
  const note = noteOf(step);
  const closed = detail.state.stage === "approved" || detail.state.stage === "declined";
  const title = TITLES[step.kind];
  return {
    key: stepKey(step.seq),
    kind: "shaping",
    title: isRound(step) ? numbered(title, step.round) : title,
    ...(isRound(step) ? { iteration: step.round } : {}),
    ...(note === undefined ? {} : { note }),
    actor: rowActor(step.actor),
    at: step.at.toISOString(),
    waiting: false,
    final: closed || !isLatestBrief(steps, step),
    children: [],
    units: [],
  };
}

/** A review belongs to its brief; any other request to the last step before it, else the first. */
function hostOf(steps: readonly ShapingStep[], request: RequestRow): ShapingStep | undefined {
  return (
    steps.find((s) => s.kind === "brief-submitted" && s.detail === request.id) ??
    steps.findLast((s) => s.at.getTime() <= request.openedAt.getTime()) ??
    steps[0]
  );
}

/** One row per recorded step, in recorded order, with the requests raised at it. */
export function shapingRows(
  detail: ShapingDetail,
  steps: readonly ShapingStep[],
  requests: readonly RequestRow[],
): readonly TimelineRow[] {
  const ordered = steps.toSorted((a, b) => a.seq - b.seq);
  const asked = requests.toSorted((a, b) => a.openedAt.getTime() - b.openedAt.getTime());
  if (ordered.length === 0) return asked.map(requestRow);
  return ordered.map((step) =>
    withChildren(
      stepRow(detail, ordered, step),
      asked.filter((r) => hostOf(ordered, r) === step).map(requestRow),
    ),
  );
}
