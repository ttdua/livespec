import { err, ok, type ChangeId, type ShapingId, type Span } from "@livespec/contracts";
import { issuesByChange } from "../domain/change-issues.ts";
import { approvalOrder, decideApproved } from "../domain/approval.ts";
import { contextOf, latestSources } from "../domain/context.ts";
import { refuse } from "../domain/decision.ts";
import { planEffects } from "../domain/effects.ts";
import { invalidBrief } from "../domain/issues.ts";
import { checkReviewDecision } from "../domain/review-guard.ts";
import type { Actor, Brief, Shaping, ShapingIssue, ShapingOutcome } from "../domain/shaping.ts";
import type { ShapingsDb } from "../store/schema.ts";
import type { ShapingsServiceDeps } from "./deps.ts";
import type { ChangeStageOf } from "./ports.ts";
import {
  Rollback,
  runCommand,
  type Prepared,
  type ShapingResult,
  type UnitCtx,
} from "./run-command.ts";

type Stages = ReadonlyMap<ChangeId, ChangeStageOf | "missing">;

const refusedBy = (step: string, code: string) =>
  new Rollback({
    code: "change-refused",
    message: `the changes service refused ${step}: ${code}`,
    details: { step, code },
  });

/** Existing changes named by the brief: the amended ones and the `dependsOn` ids. */
export function namedChanges(brief: Brief): readonly ChangeId[] {
  const deps = brief.changes.flatMap((c) =>
    c.dependsOn.flatMap((d) => ("change" in d ? [d.change] : [])),
  );
  return [...new Set([...brief.amendments.map((a) => a.changeId), ...deps])];
}

/** `amend-not-allowed` or `invalid-brief` before anything is written. */
function checkNamed(brief: Brief, stages: Stages): ShapingResult<never> | undefined {
  for (const a of brief.amendments) {
    const found = stages.get(a.changeId);
    if (found === undefined || found === "missing" || found.stage !== "not-started") {
      return refuse("amend-not-allowed", `change ${a.changeId} cannot be amended`, {
        changeId: a.changeId,
      });
    }
  }
  const issues: ShapingIssue[] = [];
  brief.changes.forEach((c, i) =>
    c.dependsOn.forEach((d, j) => {
      if ("change" in d && (stages.get(d.change) ?? "missing") === "missing") {
        issues.push({
          path: `changes.${i}.dependsOn.${j}`,
          message: "must be a change of the project",
        });
      }
    }),
  );
  return issues.length === 0 ? undefined : err(invalidBrief(issues));
}

async function createAll<DB extends ShapingsDb>(
  ctx: UnitCtx<DB>,
  shaping: Shaping,
  brief: Brief,
): Promise<ShapingOutcome["created"]> {
  const sources = await ctx.repo.sources(shaping.id);
  const findings = await ctx.repo.findings(shaping.id);
  const made = new Map<number, { id: ChangeId; name: string }>();
  for (const index of approvalOrder(brief.changes)) {
    const proposed = brief.changes[index];
    if (proposed === undefined) continue;
    const dependsOn = proposed.dependsOn.flatMap((d) => {
      const id = "change" in d ? d.change : made.get(d.proposed)?.id;
      return id === undefined ? [] : [id];
    });
    const created = await ctx.deps.changes.create(ctx.uow, {
      projectId: shaping.projectId,
      base: proposed.base,
      priority: proposed.priority,
      dependsOn,
      shapingId: shaping.id,
      context: contextOf(shaping, index, sources, findings),
      key: `shaping:${shaping.id}:${shaping.round}:${index}`,
    });
    if (!created.ok) {
      ctx.deps.logger.warn("change creation refused", {
        shapingId: shaping.id,
        step: `create:${index}`,
        code: created.error.code,
      });
      throw refusedBy(`create:${index}`, created.error.code);
    }
    made.set(index, created.value);
  }
  return [...made].toSorted(([a], [b]) => a - b).map(([index, c]) => ({ ...c, index }));
}

async function amendAll<DB extends ShapingsDb>(
  shaping: Shaping,
  ctx: UnitCtx<DB>,
  brief: Brief,
  stages: Stages,
): Promise<ShapingOutcome["amended"]> {
  const amended: { id: ChangeId; name: string }[] = [];
  for (const a of brief.amendments) {
    const done = await ctx.deps.changes.appendNote(ctx.uow, a.changeId, a.note);
    if (!done.ok) {
      ctx.deps.logger.warn("change amendment refused", {
        shapingId: shaping.id,
        step: `amend:${a.changeId}`,
        code: done.error.code,
      });
      throw refusedBy(`amend:${a.changeId}`, done.error.code);
    }
    const found = stages.get(a.changeId);
    amended.push({
      id: a.changeId,
      name: found === undefined || found === "missing" ? "" : found.name,
    });
  }
  return amended;
}

/** Creates and amends the changes of the brief in review; throws `Rollback` when one is refused. */
export async function prepareApproval<DB extends ShapingsDb>(
  ctx: UnitCtx<DB>,
  before: Shaping,
): Promise<ShapingResult<Prepared>> {
  const guard = checkReviewDecision(before, ctx.f.actor, "approve");
  if (!guard.ok) return guard;
  const brief = before.brief;
  if (brief === undefined) return refuse("not-in-review", "the brief is not in review");
  const stages = await ctx.deps.changes.stages(ctx.uow, before.projectId, namedChanges(brief));
  const refused = checkNamed(brief, stages);
  if (refused !== undefined) return refused;
  const created = await createAll(ctx, before, brief);
  const amended = await amendAll(before, ctx, brief, stages);
  const outcome: ShapingOutcome = {
    created,
    amended,
    ...(brief.noChangeReason === undefined ? {} : { noChangeReason: brief.noChangeReason }),
  };
  const decision = decideApproved(before, outcome, ctx.f);
  if (!decision.ok) return decision;
  const sources = latestSources(await ctx.repo.sources(before.id));
  for (const effect of planEffects(before, sources, outcome)) {
    await ctx.uow.enqueueEffect({
      kind: effect.kind,
      idempotencyKey: effect.key,
      payload: effect.payload,
    });
  }
  return ok({
    outcome: decision.value,
    frees: true,
    write: (repo) => repo.addChangeIssues(before.projectId, issuesByChange([{ brief, outcome }])),
  });
}

/** Approval in one unit: a refusal by the changes ports rolls everything back (`change-refused`). */
export const approve = <DB extends ShapingsDb>(
  deps: ShapingsServiceDeps<DB>,
  span: Span,
  id: ShapingId,
  actor: Actor,
) => runCommand(deps, span, id, actor, prepareApproval);
