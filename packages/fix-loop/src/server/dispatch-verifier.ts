import { ok, type Async, type ChangeId, type FindingId, type SessionId } from "@livespec/contracts";
import { traced } from "@livespec/contracts/app";
import { workBrief } from "@livespec/decider";
import type { LoopFinding } from "../domain/facts.ts";
import { inputKeys } from "../domain/input-keys.ts";
import { verifyTaskId, type ReviewDispatch } from "../domain/review-dispatch.ts";
import { changeModel } from "./builder-models.ts";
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
import { verifierTask } from "./task-text.ts";

/** Most findings one verifier takes. */
const MAX_FINDINGS = 20;

export type VerifierAsked = {
  readonly changeId: ChangeId;
  readonly findingIds: readonly FindingId[];
};

export type DispatchedVerifier = { readonly sessionId: SessionId };

type Checked = {
  readonly change: ReviewableChange;
  readonly findings: readonly LoopFinding[];
};

async function check(rt: LoopRuntime, asked: VerifierAsked): Async<Checked, string> {
  const change = await reviewableChange(rt, asked.changeId);
  if (!change.ok) return change;
  const { findingIds } = asked;
  const count = new Set(findingIds).size;
  if (count === 0 || count > MAX_FINDINGS || count !== findingIds.length) {
    return refuse("invalid-findings");
  }
  const all = (await rt.reviews.ofChange(asked.changeId)).flatMap((r) => r.findings);
  const open = new Map(all.filter((f) => f.open).map((f) => [f.id, f]));
  const missing = findingIds.filter((id) => !open.has(id));
  if (missing.length > 0) return refuse("finding-not-open", { findingIds: missing });
  return ok({ change: change.value, findings: findingIds.flatMap((id) => open.get(id) ?? []) });
}

async function launch(rt: LoopRuntime, i: Checked, dispatch: ReviewDispatch): Promise<void> {
  const { change, findings } = i;
  const cwd = await rt.git.changeWorktree(change.id);
  const headSha = await rt.git.head(change.id);
  await updateOpening(rt, dispatch.sessionId, (current) =>
    current.work.kind === "verifier" ? { ...current, work: { ...current.work, headSha } } : current,
  );
  const model = await changeModel(rt, change.id, await rt.units.ofChange(change.id));
  const phase = await rt.pack.context(change.id, "verifier");
  const pack = await rt.pack.pin(change.id);
  const text = verifierTask({ ...(phase ? { phase } : {}), changeName: change.name, findings });
  await startSubagent(
    rt,
    {
      id: dispatch.sessionId,
      taskId: dispatch.taskId,
      projectId: change.projectId,
      changeId: change.id,
      role: "verifier",
      cwd,
      work: { kind: "verifier", ...(model ? { implementerModel: model } : {}) },
      brief: workBrief({
        kind: "verifier",
        target: findings.map((f) => f.title).join("; "),
        scope: findings.map((f) => f.location).join("; "),
      }),
      phaseKind: change.phase.kind,
      ...(pack ? { pack } : {}),
    },
    { key: inputKeys.reviewTask(dispatch.taskId), text },
  );
}

export function dispatchVerifier(
  rt: LoopRuntime,
  asked: VerifierAsked,
  settle: Settle,
): Async<DispatchedVerifier, string> {
  const attributes = { "change.id": asked.changeId };
  return traced(rt.tracer, "fix_loop.dispatch_verifier", attributes, async () => {
    const at = rt.clock.now();
    const checked = await check(rt, asked);
    if (!checked.ok) return checked;
    const sessionId = rt.ids.next("session");
    const dispatch = openingDispatch(
      at,
      checked.value.change,
      { sessionId, taskId: verifyTaskId(sessionId) },
      { kind: "verifier", findingIds: asked.findingIds },
    );
    return withDispatch(rt, dispatch, settle, async () => {
      const launched = await launchOrTakeBack(rt, dispatch, () =>
        launch(rt, checked.value, dispatch),
      );
      return launched.ok ? ok({ sessionId }) : launched;
    });
  });
}
