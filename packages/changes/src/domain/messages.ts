import type { ChangeId } from "@livespec/contracts";
import type { Change, TimelineStep } from "./change.ts";

/** Why the main agent of a change is told that it can go on. */
export type MessageCause =
  | Readonly<{ kind: "resumed"; version: number }>
  | Readonly<{ kind: "unblocked"; merged: ChangeId; phaseId: string; iteration: number }>;

/** The key of the message stored for `cause`, the same whenever that cause is stored again. */
export function messageKey(id: ChangeId, cause: MessageCause): string {
  return cause.kind === "resumed"
    ? `change:${id}:resumed:${cause.version}`
    : `change:${id}:unblocked:${cause.merged}:${cause.phaseId}:${cause.iteration}`;
}

/** The key of the Input that tells of the newest Resume, whichever Resume stored the message. */
export function resumeInputKey(id: ChangeId, steps: readonly TimelineStep[]): string | undefined {
  const newest = steps.findLast((step) => step.kind === "resumed");
  return newest && `change:${id}:resumed:${newest.seq}`;
}

export const RESUMED_TEXT = [
  "This change was resumed.",
  "Read its status with `get_status` and go on with the work of its current phase.",
  "If a dependency had held `next_phase`, call it again.",
].join(" ");

/** What the main agent reads once `merged`, its last open dependency, is merged. */
export const unblockedText = (merged: Pick<Change, "id" | "name">): string =>
  [
    `The change \`${merged.name}\` (${merged.id}), which this change depends on, is merged.`,
    "No dependency blocks this change any more.",
    "If `next_phase` was refused, call it again.",
  ].join(" ");
