import { ok, type ChangeId } from "@livespec/contracts";
import type { Change } from "./change.ts";
import { makeEvent, makeStep, refuse, type Decision, type Facts } from "./decision.ts";
import { allocateName } from "./names.ts";
import type { NewChange } from "./validate-change.ts";

export type CreateContext = Readonly<{
  /** Every name ever used in the project. */
  taken: ReadonlySet<string>;
  /** The stored changes among `input.dependsOn`. */
  dependencies: readonly Change[];
  /** The stored change named by `input.followUpOf`, when any. */
  followUp?: Change;
}>;

function referenceRefusal(input: NewChange, ctx: CreateContext): Decision | undefined {
  const known = new Set(
    ctx.dependencies.filter((c) => c.projectId === input.projectId).map((c) => c.id),
  );
  const missing = input.dependsOn.filter((id) => !known.has(id));
  if (missing.length > 0) {
    return refuse("dependency-not-found", "a dependency is not a change of the project", {
      dependencies: missing,
    });
  }
  if (input.followUpOf === undefined) return undefined;
  const followUp = ctx.followUp;
  if (followUp === undefined || followUp.projectId !== input.projectId) {
    return refuse("follow-up-not-found", "the follow-up target is not a change of the project");
  }
  if (followUp.state.stage !== "closed") {
    return refuse("follow-up-not-closed", "the follow-up target is not closed");
  }
  return undefined;
}

/** A new, not-started change named from the free names of its project. */
export function decideCreate(
  input: NewChange,
  id: ChangeId,
  ctx: CreateContext,
  f: Facts,
): Decision {
  const refused = referenceRefusal(input, ctx);
  if (refused) return refused;
  const change: Change = {
    id,
    projectId: input.projectId,
    name: allocateName(input.base, ctx.taken),
    createdAt: f.now,
    priority: input.priority,
    dependsOn: input.dependsOn,
    ...(input.followUpOf && { followUpOf: input.followUpOf }),
    ...(input.shapingId && { shapingId: input.shapingId }),
    context: input.context,
    state: { stage: "not-started" },
    version: 1,
  };
  return ok({
    change,
    steps: [makeStep(change, "created", f)],
    events: [
      makeEvent(f, change, "change.created", {
        changeId: id,
        name: change.name,
        ...(input.shapingId && { shapingId: input.shapingId }),
      }),
    ],
  });
}
