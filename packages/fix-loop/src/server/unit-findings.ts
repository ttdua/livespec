import type { Build } from "../domain/build.ts";
import type { LoopFinding } from "../domain/facts.ts";
import type { FixLoopServiceDeps } from "./deps.ts";

export type UnitFindings = {
  /** The open findings that reopen the build's unit. */
  readonly toFix: readonly LoopFinding[];
  /**
   * Whether an open finding keeps the unit from done: one that reopens it, or any of its own
   * review rounds.
   */
  readonly keepsOpen: boolean;
};

/** The open findings of the build's unit, from one read. */
export async function unitFindings(
  deps: FixLoopServiceDeps,
  build: Pick<Build, "changeId" | "unitId">,
): Promise<UnitFindings> {
  const rounds = await deps.reviews.ofChange(build.changeId);
  const open = rounds.flatMap((r) =>
    r.findings.filter((f) => f.open).map((finding) => ({ finding, subject: r.subject })),
  );
  const toFix = open.map((o) => o.finding).filter((f) => f.unitId === build.unitId);
  const ofOwnReview = open.some(
    (o) => o.subject.kind === "unit" && o.subject.unitId === build.unitId,
  );
  return { toFix, keepsOpen: toFix.length > 0 || ofOwnReview };
}

/** The open findings that reopen the build's unit. */
export async function openFindings(
  deps: FixLoopServiceDeps,
  build: Pick<Build, "changeId" | "unitId">,
): Promise<readonly LoopFinding[]> {
  return (await unitFindings(deps, build)).toFix;
}
