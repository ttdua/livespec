import {
  err,
  ok,
  type Async,
  type ChangeId,
  type ReviewId,
  type SessionId,
} from "@livespec/contracts";
import { traced } from "@livespec/contracts/app";
import { workBrief, type ReviewerPersona } from "@livespec/decider";
import type { LoopRound, LoopUnit } from "../domain/facts.ts";
import { isBuilt } from "../domain/finish-result.ts";
import { inputKeys } from "../domain/input-keys.ts";
import {
  reviewTaskId,
  type ReviewDispatch,
  type ReviewSubject,
} from "../domain/review-dispatch.ts";
import { reviewRange } from "../domain/review-range.ts";
import { changeModel, unitModel } from "./builder-models.ts";
import type { LoopRuntime } from "./deps.ts";
import {
  launchOrTakeBack,
  openingDispatch,
  refuse,
  reviewableChange,
  startSubagent,
  withDispatch,
  type ReviewableChange,
  type Settle,
} from "./open-review.ts";
import { updateOpening } from "./review-store.ts";
import { reviewerTask } from "./task-text.ts";

export type ReviewerAsked = {
  readonly changeId: ChangeId;
  readonly subject: ReviewSubject;
  readonly persona?: string;
};

export type DispatchedReviewer = { readonly roundId: ReviewId; readonly sessionId: SessionId };

const isPersona = (s: string): s is ReviewerPersona =>
  s === "security" || s === "performance" || s === "ui";

type Checked = {
  readonly change: ReviewableChange;
  readonly subject: ReviewSubject;
  readonly persona?: ReviewerPersona;
  readonly units: readonly LoopUnit[];
  /** The unit under review; absent for the whole change. */
  readonly unit?: LoopUnit;
};

async function check(rt: LoopRuntime, asked: ReviewerAsked): Async<Checked, string> {
  const change = await reviewableChange(rt, asked.changeId);
  if (!change.ok) return change;
  const { persona, subject } = asked;
  if (persona !== undefined && !isPersona(persona)) return refuse("invalid-persona");
  const units = await rt.units.ofChange(asked.changeId);
  const unit = subject.kind === "unit" ? units.find((u) => u.id === subject.unitId) : undefined;
  if (subject.kind === "unit" && (unit === undefined || !isBuilt(unit))) {
    return refuse("unit-not-built");
  }
  return ok({
    change: change.value,
    subject,
    units,
    ...(persona ? { persona } : {}),
    ...(unit ? { unit } : {}),
  });
}

/** Opens the session of the reviewer of `round` and gives it its task. */
async function launch(
  rt: LoopRuntime,
  i: Checked,
  dispatch: ReviewDispatch,
  round: LoopRound,
): Promise<void> {
  const { change, subject, persona, unit } = i;
  const cwd = await rt.git.changeWorktree(change.id);
  const range = reviewRange({
    subject,
    ...(persona ? { persona } : {}),
    phaseId: round.phaseId,
    rounds: await rt.reviews.ofChange(change.id),
    head: round.headSha,
    base: await rt.git.reviewBase(change.id, round.headSha),
    ...(unit ? { unit } : {}),
  });
  const diff = await rt.git.diffStat(change.id, range.from, range.to);
  const model = unit
    ? await unitModel(rt, change.id, unit)
    : await changeModel(rt, change.id, i.units);
  const phase = await rt.pack.context(change.id, "reviewer", persona);
  const pack = await rt.pack.pin(change.id);
  const text = reviewerTask({
    ...(phase ? { phase } : {}),
    changeName: change.name,
    ...(unit ? { unitName: unit.name } : {}),
    ...(persona ? { persona } : {}),
    commit: round.headSha,
    range,
  });
  await startSubagent(
    rt,
    {
      id: dispatch.sessionId,
      taskId: dispatch.taskId,
      projectId: change.projectId,
      changeId: change.id,
      role: "reviewer",
      cwd,
      work: {
        kind: "reviewer",
        ...(persona ? { persona } : {}),
        ...(model ? { implementerModel: model } : {}),
      },
      brief: workBrief({ kind: "reviewer", ...(persona ? { persona } : {}), diff, summary: "" }),
      phaseKind: change.phase.kind,
      ...(pack ? { pack } : {}),
    },
    { key: inputKeys.reviewTask(dispatch.taskId), text },
  );
}

/** Opens the round for the reserved session, then the session; a refused round opens none. */
async function open(
  rt: LoopRuntime,
  i: Checked,
  dispatch: ReviewDispatch,
): Async<DispatchedReviewer, string> {
  const { sessionId } = dispatch;
  const opened = await rt.reviews.openRound({
    changeId: i.change.id,
    subject: i.subject,
    ...(i.persona ? { persona: i.persona } : {}),
    reviewerSession: sessionId,
  });
  if (!opened.ok) {
    const state = { kind: "cancelled", reason: opened.error.code, at: rt.clock.now() } as const;
    await updateOpening(rt, sessionId, (current) => ({ ...current, state }));
    return err(opened.error);
  }
  const roundId = opened.value.id;
  const launched = await launchOrTakeBack(rt, dispatch, async () => {
    await updateOpening(rt, sessionId, (current) =>
      current.work.kind === "reviewer"
        ? { ...current, work: { ...current.work, roundId } }
        : current,
    );
    await launch(rt, i, dispatch, opened.value);
  });
  return launched.ok ? ok({ roundId, sessionId }) : launched;
}

export function dispatchReviewer(
  rt: LoopRuntime,
  asked: ReviewerAsked,
  settle: Settle,
): Async<DispatchedReviewer, string> {
  const unitId = asked.subject.kind === "unit" ? asked.subject.unitId : undefined;
  const attributes = { "change.id": asked.changeId, ...(unitId ? { "unit.id": unitId } : {}) };
  return traced(rt.tracer, "fix_loop.dispatch_reviewer", attributes, async () => {
    const at = rt.clock.now();
    const checked = await check(rt, asked);
    if (!checked.ok) return checked;
    const { change, subject, persona } = checked.value;
    const sessionId = rt.ids.next("session");
    const dispatch = openingDispatch(
      at,
      change,
      { sessionId, taskId: reviewTaskId(sessionId) },
      { kind: "reviewer", subject, ...(persona ? { persona } : {}) },
    );
    return withDispatch(rt, dispatch, settle, () => open(rt, checked.value, dispatch));
  });
}
