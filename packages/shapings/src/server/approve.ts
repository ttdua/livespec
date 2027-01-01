import { err, ok, type ChangeId } from "@livespec/contracts";
import { issuesByChange } from "../domain/change-issues.ts";
import { approvalOrder, decideApproved } from "../domain/approval.ts";
import {
  approvalWords,
  type ApprovalComment,
  type ApprovalWords,
} from "../domain/approval-words.ts";
import { contextOf, latestSources } from "../domain/context.ts";
import { refuse } from "../domain/decision.ts";
import { planEffects } from "../domain/effects.ts";
import { invalidBrief } from "../domain/issues.ts";
import { applyProposal } from "../domain/proposal.ts";
import { checkReviewDecision } from "../domain/review-guard.ts";
import type { Brief, Shaping, ShapingIssue, ShapingOutcome } from "../domain/shaping.ts";
import type { ShapingsDb } from "../store/schema.ts";
import type { ChangeStageOf } from "./ports.ts";
import { Rollback, type Prepared, type ShapingResult, type UnitCtx } from "./run-command.ts";

/** What the user sends with an approval. */
export type ApprovalInput = Readonly<{
  notes: string;
  comments: readonly ApprovalComment[];
  /** The reviewed proposal, checked here; needed when the brief proposes changes. */
  proposal?: unknown;
}>;

type Stages = ReadonlyMap<ChangeId, ChangeStageOf | "missing">;

const refusedBy = (step: string, action: string, code: string) =>
  new Rollback({
    code: "change-refused",
    message: `the changes service refused to ${action}: ${code}`,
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
      const named =
        found === undefined || found === "missing" ? "the change" : `change ${found.name}`;
      return refuse("amend-not-allowed", `${named} cannot be amended`, { changeId: a.changeId });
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
  words: ApprovalWords,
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
      context: {
        ...contextOf(shaping, index, sources, findings),
        notes: words.byIndex[index] ?? [],
      },
      key: `shaping:${shaping.id}:${shaping.round}:${index}`,
    });
    if (!created.ok) {
      ctx.deps.logger.warn("change creation refused", {
        shapingId: shaping.id,
        step: `create:${index}`,
        code: created.error.code,
      });
      throw refusedBy(`create:${index}`, `create ${proposed.base}`, created.error.code);
    }
    made.set(index, created.value);
  }
  return [...made].toSorted(([a], [b]) => a - b).map(([index, c]) => ({ ...c, index }));
}

/** Throws `Rollback` when a change did not get the name shown for it; `shown` is in brief order. */
function checkNames(created: ShapingOutcome["created"], shown: readonly string[]): void {
  const names = created.flatMap(({ index, name }) => {
    const wanted = shown[index];
    return wanted === undefined || wanted === name ? [] : [{ shown: wanted, actual: name }];
  });
  if (names.length === 0) return;
  throw new Rollback({
    code: "names-changed",
    message: "a change can no longer get the name that was shown",
    details: { names },
  });
}

async function amendAll<DB extends ShapingsDb>(
  shaping: Shaping,
  ctx: UnitCtx<DB>,
  brief: Brief,
  stages: Stages,
  notes: readonly string[],
): Promise<ShapingOutcome["amended"]> {
  const amended: { id: ChangeId; name: string }[] = [];
  for (const a of brief.amendments) {
    const found = stages.get(a.changeId);
    const name = found === undefined || found === "missing" ? "" : found.name;
    for (const note of [a.note, ...notes]) {
      const done = await ctx.deps.changes.appendNote(ctx.uow, a.changeId, note);
      if (done.ok) continue;
      ctx.deps.logger.warn("change amendment refused", {
        shapingId: shaping.id,
        step: `amend:${a.changeId}`,
        code: done.error.code,
      });
      throw refusedBy(
        `amend:${a.changeId}`,
        `amend ${name === "" ? "the change" : name}`,
        done.error.code,
      );
    }
    amended.push({ id: a.changeId, name });
  }
  return amended;
}

/**
 * Applies the reviewed proposal to the brief in review, then creates and amends its changes with
 * the words of `input`. Throws `Rollback` when a change is refused or gets another name than shown.
 */
export const prepareApproval =
  (input: ApprovalInput) =>
  async <DB extends ShapingsDb>(
    ctx: UnitCtx<DB>,
    before: Shaping,
  ): Promise<ShapingResult<Prepared>> => {
    const guard = checkReviewDecision(before, ctx.f.actor, "approve");
    if (!guard.ok) return guard;
    if (before.brief === undefined) return refuse("not-in-review", "the brief is not in review");
    const reviewed = applyProposal(before.brief, input.proposal);
    if (!reviewed.ok) return reviewed;
    const { brief, names } = reviewed.value;
    const stages = await ctx.deps.changes.stages(ctx.uow, before.projectId, namedChanges(brief));
    const refused = checkNamed(brief, stages);
    if (refused !== undefined) return refused;
    const words = approvalWords(before.brief, input.notes, input.comments);
    const created = await createAll(ctx, { ...before, brief }, brief, words);
    checkNames(created, names);
    const amended = await amendAll(before, ctx, brief, stages, words.everyChange);
    const outcome: ShapingOutcome = {
      created,
      amended,
      ...(brief.noChangeReason === undefined ? {} : { noChangeReason: brief.noChangeReason }),
    };
    const decision = decideApproved(before, brief, outcome, ctx.f);
    if (!decision.ok) return decision;
    const sources = latestSources(await ctx.repo.sources(before.id));
    for (const effect of planEffects({ ...before, brief }, sources, outcome)) {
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
  };
