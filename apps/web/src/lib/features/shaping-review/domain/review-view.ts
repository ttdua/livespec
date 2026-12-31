import type { ChangeId, RequestId } from "@livespec/contracts";
import type { RequestView } from "@livespec/requests";
import type { Brief, ShapingDetail, ShapingStep } from "@livespec/shapings";
import type { ReviewContentView, ShapingReviewView } from "./types.ts";

type Step = Pick<ShapingStep, "kind" | "detail" | "round">;

/** What the view of a review is built from. */
export type ReviewSources = Readonly<{
  request: Pick<RequestView, "id" | "projectId" | "state" | "content">;
  shaping: Pick<ShapingDetail, "brief" | "state" | "findings">;
  steps: readonly Step[];
  changes: readonly Readonly<{ id: ChangeId; name: string }>[];
}>;

/** The brief of review `id` with its round; `undefined` once a later brief was submitted. */
export function reviewedBrief(
  id: RequestId,
  brief: Brief | undefined,
  steps: readonly Step[],
): Readonly<{ brief: Brief; round: number }> | undefined {
  const latest = steps.findLast((step) => step.kind === "brief-submitted");
  return brief !== undefined && latest?.detail === id ? { brief, round: latest.round } : undefined;
}

function changeNames(brief: Brief, changes: ReviewSources["changes"]) {
  const named = new Set<ChangeId>([
    ...brief.amendments.map(({ changeId }) => changeId),
    ...brief.changes.flatMap((c) => c.dependsOn.flatMap((d) => ("change" in d ? [d.change] : []))),
  ]);
  return Object.fromEntries(
    changes.filter(({ id }) => named.has(id)).map(({ id, name }) => [id, name]),
  );
}

const createdNames = ({ state }: ReviewSources["shaping"]): readonly string[] =>
  state.stage === "approved"
    ? state.outcome.created.toSorted((a, b) => a.index - b.index).map(({ name }) => name)
    : [];

function contentOf(
  { request, shaping, steps, changes }: ReviewSources,
  preview: readonly string[],
): ReviewContentView {
  const reviewed = reviewedBrief(request.id, shaping.brief, steps);
  if (reviewed === undefined) {
    return { kind: "replaced", briefing: request.content.briefing.map(({ text }) => text) };
  }
  const closed = request.state.stage !== "open";
  return {
    kind: "brief",
    brief: reviewed.brief,
    findings: shaping.findings.filter(({ round }) => round <= reviewed.round),
    changeNames: changeNames(reviewed.brief, changes),
    names: closed ? createdNames(shaping) : preview,
    closed,
  };
}

/** The view of a review over what was read for it at `at`; `preview` names an open one's changes. */
export const reviewView = (
  sources: ReviewSources,
  at: Readonly<{ version: string; contentVersion: string }>,
  preview: readonly string[],
): ShapingReviewView => ({
  requestId: sources.request.id,
  projectId: sources.request.projectId,
  ...at,
  content: contentOf(sources, preview),
});
