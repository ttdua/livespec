import type { ChangesService } from "@livespec/changes";
import type { ProjectId, RequestId, ShapingId } from "@livespec/contracts";
import type { RequestsService, RequestView } from "@livespec/requests";
import type { Brief, ShapingsService } from "@livespec/shapings";
import { applyProposal, approvalOrder, type ProposalEdit } from "@livespec/shapings/proposal";
import { itemVersion } from "#lib/features/dialogs/domain.ts";
import { requestVersion } from "#lib/features/requests/domain.ts";
import { readStable } from "#lib/features/requests/server/stable-read.ts";
import { digestOf } from "#lib/server/digest.ts";
import { reviewedBrief, reviewView } from "../domain/review-view.ts";
import type { ShapingReviewView } from "../domain/types.ts";

export type ShapingReviewService = Readonly<{
  /** The content of a Shaping review; `undefined` for an unknown request and another kind. */
  view(id: RequestId): Promise<ShapingReviewView | undefined>;
  /**
   * The names an approval with `edits` would give, in brief order; `null` when they do not fit the
   * brief or break a rule, `undefined` for an unknown request and another kind.
   */
  previewNames(
    id: RequestId,
    edits: readonly ProposalEdit[],
  ): Promise<readonly string[] | null | undefined>;
}>;

export type ShapingReviewDeps = Readonly<{
  requests: Pick<RequestsService, "get">;
  shapings: Pick<ShapingsService, "get" | "timeline">;
  changes: Pick<ChangesService, "listChanges" | "previewNames">;
}>;

type Review = Readonly<{ request: RequestView; shapingId: ShapingId }>;

async function reviewOf(deps: ShapingReviewDeps, id: RequestId): Promise<Review | undefined> {
  const found = await deps.requests.get(id);
  if (!found.ok) return undefined;
  const { kind, subject } = found.value;
  if (kind !== "shaping-review" || subject.kind !== "shaping") return undefined;
  return { request: found.value, shapingId: subject.shapingId };
}

/** Asked in approval order, which decides who gets which suffix. */
async function namesOf(
  changes: ShapingReviewDeps["changes"],
  projectId: ProjectId,
  brief: Brief,
): Promise<readonly string[]> {
  const order = approvalOrder(brief.changes);
  const bases = order.map((index) => brief.changes[index]?.base ?? "");
  const names = await changes.previewNames(projectId, bases);
  return brief.changes.map((_, index) => names[order.indexOf(index)] ?? "");
}

/** @throws when the Shaping of the review is gone. */
async function read(deps: ShapingReviewDeps, request: RequestView, shapingId: ShapingId) {
  const shaping = await deps.shapings.get(shapingId);
  if (!shaping.ok) throw new Error(`shaping ${shapingId} of a review: ${shaping.error.code}`);
  const steps = await deps.shapings.timeline(shapingId);
  const reviewed = reviewedBrief(request.id, shaping.value.brief, steps);
  const open = request.state.stage === "open" && reviewed !== undefined;
  return {
    shaping: shaping.value,
    steps,
    changes: await deps.changes.listChanges(request.projectId),
    preview: open ? await namesOf(deps.changes, request.projectId, reviewed.brief) : [],
  };
}

/** Read again when the request moves, so an approval cannot fall between the reads. */
async function viewOf(deps: ShapingReviewDeps, first: Review): Promise<ShapingReviewView> {
  let { request } = first;
  const stamp = async (): Promise<string> => {
    const found = await deps.requests.get(request.id);
    if (!found.ok) throw new Error(`request ${request.id}: ${found.error.code}`);
    request = found.value;
    return JSON.stringify([request.version, request.contentVersion]);
  };
  const { value } = await readStable(stamp, () => read(deps, request, first.shapingId));
  return reviewView(
    { request, ...value },
    {
      version: itemVersion(requestVersion(request, digestOf)),
      contentVersion: request.contentVersion,
    },
    value.preview,
  );
}

async function previewOf(
  deps: ShapingReviewDeps,
  { request, shapingId }: Review,
  edits: readonly ProposalEdit[],
): Promise<readonly string[] | null> {
  const shaping = await deps.shapings.get(shapingId);
  if (!shaping.ok) return null;
  const steps = await deps.shapings.timeline(shapingId);
  const reviewed = reviewedBrief(request.id, shaping.value.brief, steps);
  if (reviewed === undefined || request.state.stage !== "open") return null;
  const applied = applyProposal(
    reviewed.brief,
    edits.map((edit) => ({ ...edit, name: edit.base })),
  );
  return applied.ok ? namesOf(deps.changes, request.projectId, applied.value.brief) : null;
}

export const createShapingReview = (deps: ShapingReviewDeps): ShapingReviewService => ({
  async view(id) {
    const found = await reviewOf(deps, id);
    return found === undefined ? undefined : viewOf(deps, found);
  },
  async previewNames(id, edits) {
    const found = await reviewOf(deps, id);
    return found === undefined ? undefined : previewOf(deps, found, edits);
  },
});
