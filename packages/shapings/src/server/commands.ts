import { ok, type ChangeId, type ShapingId, type Span } from "@livespec/contracts";
import { decideOpen } from "../domain/open.ts";
import {
  decideAddSources,
  decideRecordFindings,
  decideRecordProgress,
  decideRecordRelated,
  freshSources,
  toFindings,
} from "../domain/records.ts";
import { decideDecline, decideRequestChanges, decideSubmitBrief } from "../domain/review.ts";
import { referenceVersion } from "../domain/reference-version.ts";
import { reviewContent, type ReviewContent } from "../domain/review-content.ts";
import { checkRecording } from "../domain/review-guard.ts";
import { refuse } from "../domain/decision.ts";
import type { Actor, Brief, Shaping } from "../domain/shaping.ts";
import { validateBrief } from "../domain/validate-brief.ts";
import { validateFindings } from "../domain/validate-findings.ts";
import { validateOpen, validateSources } from "../domain/validate-open.ts";
import { validateRelated } from "../domain/validate-related.ts";
import type { ShapingsDb } from "../store/schema.ts";
import { namedChanges } from "./approve.ts";
import { readRepo, type ShapingsServiceDeps } from "./deps.ts";
import {
  activateInUnit,
  bumpAll,
  runCommand,
  Rollback,
  runUnit,
  type Prepared,
  type ShapingResult,
  type UnitCtx,
} from "./run-command.ts";

/** Maps a decision to what the unit writes; a refusal passes through. */
const prepared = (
  decision: ReturnType<typeof decideDecline>,
  more: Omit<Prepared, "outcome"> = {},
): ShapingResult<Prepared> => (decision.ok ? ok({ outcome: decision.value, ...more }) : decision);

export async function open<DB extends ShapingsDb>(
  deps: ShapingsServiceDeps<DB>,
  span: Span,
  raw: unknown,
  actor: Actor,
): Promise<ShapingResult<Shaping>> {
  const valid = validateOpen(raw);
  if (!valid.ok) return valid;
  const input = valid.value;
  span.setAttribute("project.id", input.projectId);
  if (input.key !== undefined) {
    const existing = await readRepo(deps).byKey(input.projectId, input.key);
    if (existing !== undefined) {
      span.setAttribute("shaping.id", existing.id);
      return ok(existing);
    }
  }
  const pin = await deps.pins.pin(input.projectId);
  if (!pin.ok) {
    deps.logger.warn("shaping pack pin unavailable", {
      projectId: input.projectId,
      code: pin.error.code,
    });
    return pin;
  }
  const ran = await runUnit<DB, Shaping>(deps, actor, async (ctx) => {
    if (input.key !== undefined) {
      const existing = await ctx.repo.byKey(input.projectId, input.key);
      if (existing !== undefined) return { kind: "done", result: ok(existing) };
    }
    const decision = decideOpen(
      input,
      {
        id: deps.ids.next("shaping"),
        pin: pin.value,
        activeCount: await ctx.repo.countActive(),
        limit: ctx.limit,
        queued: (await ctx.repo.queuedOldestFirst(1)).length > 0,
      },
      ctx.f,
    );
    if (!decision.ok) throw new Rollback(decision.error);
    const { shaping, steps, events } = decision.value;
    const stored = input.sources.map((s, i) => ({ ...s, seq: i + 1, addedAt: ctx.f.now }));
    await ctx.repo.insert(shaping, stored, input.key);
    await ctx.repo.appendSteps(steps.map((s, i) => ({ ...s, shapingId: shaping.id, seq: i + 1 })));
    for (const event of events) ctx.uow.recordEvent(event);
    await bumpAll(ctx.repo, new Set([shaping.projectId]));
    return { kind: "done", result: ok(shaping) };
  });
  if (ran.kind === "stale") throw new Error("a new shaping cannot be stale");
  if (ran.result.ok) span.setAttribute("shaping.id", ran.result.value.id);
  return ran.result;
}

export const addSources = <DB extends ShapingsDb>(
  deps: ShapingsServiceDeps<DB>,
  span: Span,
  id: ShapingId,
  raw: unknown,
  actor: Actor,
) =>
  runCommand(deps, span, id, actor, async ({ repo, f }, before) => {
    const valid = validateSources(raw);
    if (!valid.ok) return valid;
    const stored = await repo.sources(id);
    const decision = decideAddSources(before, stored, valid.value, f);
    const fresh = freshSources(stored, valid.value);
    const last = stored.at(-1)?.seq ?? 0;
    return prepared(decision, {
      write: (r) =>
        r.addSources(
          fresh.map((s, i) => ({ ...s, shapingId: id, seq: last + 1 + i, addedAt: f.now })),
        ),
    });
  });

export const recordRelatedIssues = <DB extends ShapingsDb>(
  deps: ShapingsServiceDeps<DB>,
  span: Span,
  id: ShapingId,
  raw: unknown,
  actor: Actor,
) =>
  runCommand(deps, span, id, actor, async ({ f }, before) => {
    const guard = checkRecording(before);
    if (!guard.ok) return guard;
    const valid = validateRelated(raw);
    if (!valid.ok) return valid;
    return prepared(decideRecordRelated(before, valid.value, f), {
      write: (r) => r.putRelated(id, valid.value),
    });
  });

export const recordFindings = <DB extends ShapingsDb>(
  deps: ShapingsServiceDeps<DB>,
  span: Span,
  id: ShapingId,
  raw: unknown,
  actor: Actor,
) =>
  runCommand(deps, span, id, actor, async ({ repo, f }, before) => {
    const guard = checkRecording(before);
    if (!guard.ok) return guard;
    const valid = validateFindings(raw);
    if (!valid.ok) return valid;
    const last = (await repo.findings(id)).at(-1)?.seq ?? 0;
    const rows = toFindings(before, valid.value, last + 1, f);
    return prepared(decideRecordFindings(before, valid.value, f), {
      write: (r) => r.addFindings(rows.map((row) => ({ ...row, shapingId: id }))),
    });
  });

export const recordProgress = <DB extends ShapingsDb>(
  deps: ShapingsServiceDeps<DB>,
  span: Span,
  id: ShapingId,
  text: string,
  actor: Actor,
) =>
  runCommand(deps, span, id, actor, async ({ f }, before) =>
    prepared(decideRecordProgress(before, text, f), {}),
  );

async function coverable<DB extends ShapingsDb>(ctx: UnitCtx<DB>, id: ShapingId) {
  const numbers = new Set<number>();
  for (const s of await ctx.repo.sources(id)) if (s.kind === "issue") numbers.add(s.number);
  for (const r of await ctx.repo.related(id)) numbers.add(r.number);
  return numbers;
}

/** The reference version and the text of the review request of `brief`, read through the unit. */
async function reviewOf<DB extends ShapingsDb>(
  ctx: UnitCtx<DB>,
  shaping: Shaping,
  brief: Brief,
): Promise<{ version: number; content: ReviewContent }> {
  const steps = await ctx.repo.timeline(shaping.id);
  const findings = await ctx.repo.findings(shaping.id);
  const stages = await ctx.deps.changes.stages(ctx.uow, shaping.projectId, namedChanges(brief));
  const changeNames = new Map(
    [...stages].flatMap(([id, found]): [ChangeId, string][] =>
      found === "missing" ? [] : [[id, found.name]],
    ),
  );
  const { title, round } = shaping;
  return {
    version: referenceVersion(steps),
    content: reviewContent({ title, round, brief, findings, changeNames }),
  };
}

export const submitBrief = <DB extends ShapingsDb>(
  deps: ShapingsServiceDeps<DB>,
  span: Span,
  id: ShapingId,
  raw: unknown,
  actor: Actor,
) =>
  runCommand(deps, span, id, actor, async (ctx, before) => {
    const guard = checkRecording(before);
    if (!guard.ok) return guard;
    const valid = validateBrief(raw, { coverable: await coverable(ctx, id) });
    if (!valid.ok) return valid;
    const review = await deps.reviews.open(ctx.uow, {
      projectId: before.projectId,
      shapingId: id,
      round: before.round,
      ...(await reviewOf(ctx, before, valid.value)),
      key: `shaping:${id}:review:${before.round}`,
    });
    if (!review.ok) {
      deps.logger.warn("shaping review unavailable", { shapingId: id, code: review.error.code });
      return refuse("review-unavailable", "the review request could not be opened");
    }
    return prepared(decideSubmitBrief(before, valid.value, review.value, ctx.f));
  });

/** Ends the review with the user's `note` and starts the next round. */
export const prepareRequestChanges =
  (note: string) =>
  async <DB extends ShapingsDb>(
    { f }: UnitCtx<DB>,
    before: Shaping,
  ): Promise<ShapingResult<Prepared>> =>
    prepared(decideRequestChanges(before, note, f));

export const requestChanges = <DB extends ShapingsDb>(
  deps: ShapingsServiceDeps<DB>,
  span: Span,
  id: ShapingId,
  note: string,
  actor: Actor,
) => runCommand(deps, span, id, actor, prepareRequestChanges(note));

export const decline = <DB extends ShapingsDb>(
  deps: ShapingsServiceDeps<DB>,
  span: Span,
  id: ShapingId,
  reason: string,
  actor: Actor,
) =>
  runCommand(deps, span, id, actor, async ({ uow, f }, before) => {
    const review = before.state.stage === "active" ? before.state.review : undefined;
    return prepared(decideDecline(before, reason, f), {
      frees: true,
      write: async () => {
        if (review !== undefined) await deps.reviews.withdraw(uow, review.requestId, reason);
      },
    });
  });

/** Activates queued Shapings while places are free; one unit, versions bumped last. */
export async function activateQueued<DB extends ShapingsDb>(
  deps: ShapingsServiceDeps<DB>,
): Promise<readonly ShapingId[]> {
  const ran = await runUnit<DB, readonly ShapingId[]>(deps, "application", async (ctx) => {
    const { events, projects } = await activateInUnit(ctx.repo, ctx.limit, ctx.f);
    for (const event of events) ctx.uow.recordEvent(event);
    await bumpAll(ctx.repo, projects);
    // `activateInUnit` emits only `shaping.activated`, one per queued Shaping it activated.
    const ids = events.flatMap((e) =>
      e.type === "shaping.activated" ? [e.payload.shapingId] : [],
    );
    return { kind: "done", result: ok(ids) };
  });
  if (ran.kind === "stale") throw new Error("activation cannot be stale");
  return ran.result.ok ? ran.result.value : [];
}
