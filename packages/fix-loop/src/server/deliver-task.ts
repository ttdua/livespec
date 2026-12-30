import type { Span } from "@livespec/contracts";
import type { Attempt } from "../domain/attempt.ts";
import type { Build, BuildState } from "../domain/build.ts";
import type { LoopChange, LoopSession, LoopUnit } from "../domain/facts.ts";
import { firstRoundOf } from "../domain/choose-session.ts";
import { inputKeys } from "../domain/input-keys.ts";
import { latestSession } from "./build-facts.ts";
import { readRepo } from "./build-store.ts";
import type { LoopRuntime } from "./deps.ts";
import { fitTask } from "./fit-task.ts";
import { implementerRequest } from "./implementer-request.ts";
import { newSession } from "./round-session.ts";
import { openFindings, unitFindings } from "./unit-findings.ts";

export type Delivery = {
  readonly build: Build;
  readonly state: Extract<BuildState, { kind: "building" }>;
  readonly change: LoopChange;
  readonly unit: LoopUnit;
  readonly span: Span;
};

export type Delivered =
  | { readonly kind: "delivered"; readonly session: LoopSession }
  /** The session of the round cannot be reattached. */
  | { readonly kind: "lost" }
  /** The session runs a turn or waits for its launch; the effort is set once that is over. */
  | { readonly kind: "busy" }
  /** The change has closed. */
  | { readonly kind: "work-closed" }
  | { readonly kind: "workspace-failed" };

/** Opens the reserved session, closing the one it follows. */
async function openSession(
  rt: LoopRuntime,
  d: Delivery,
): Promise<"opened" | "workspace-failed" | "work-closed"> {
  const { build, state, unit } = d;
  const worktree = await rt.units.worktree(build.changeId, unit.name);
  if (!worktree.ok) return "workspace-failed";
  const attempts = await readRepo(rt).attemptsOfUnit(build.unitId);
  const earlier = attempts.filter((a) => a.taskId !== state.taskId);
  const choice = await newSession(rt, { build, round: state.round, attempts: earlier });
  const request = await implementerRequest(rt, {
    build,
    change: d.change,
    unit,
    round: state.round,
    taskId: state.taskId,
    sessionId: state.sessionId,
    cwd: worktree.value.path,
    choice,
    earlier,
    findings: await openFindings(rt, d.build),
  });
  if (choice.close !== undefined) await rt.sessions.close(choice.close);
  const opened = await rt.sessions.open(request);
  if (opened.ok) return "opened";
  if (opened.error.code === "work-closed") return "work-closed";
  throw new Error(`implementer session refused: ${opened.error.code}`);
}

/** Whether the task's session was opened for this round, not resumed from an earlier one. */
const isFresh = (d: Delivery, attempts: readonly Attempt[]): boolean =>
  attempts.every((a) => a.taskId !== d.state.taskId || a.round === d.state.round);

/** The task text; a session new to the task also gets the earlier attempts. */
async function taskText(
  rt: LoopRuntime,
  d: Delivery,
  attempts: readonly Attempt[],
): Promise<string> {
  const { build, state } = d;
  const fresh = isFresh(d, attempts);
  const later = state.round >= 2 || build.budgetFrom > 0;
  const history = fresh && later ? attempts.filter((a) => a.taskId !== state.taskId) : [];
  const phase = await rt.pack.context(build.changeId, "implementer");
  const { toFix, keepsOpen } = await unitFindings(rt, build);
  return fitTask({
    ...(phase ? { phase } : {}),
    changeName: d.change.name,
    unit: d.unit,
    round: state.round,
    findings: toFix,
    keepsOpen,
    history,
  });
}

/** Sets the effort the round asks for; `done` also when the agent refused it, which is logged. */
async function raiseEffort(
  rt: LoopRuntime,
  d: Delivery,
  session: LoopSession,
): Promise<"done" | "busy"> {
  const highestFrom = firstRoundOf("resume-round-four", d.state.round);
  if (highestFrom === undefined) return "done";
  const set = await rt.sessions.setFixRoundEffort(session.id, highestFrom);
  if (set.ok) return "done";
  if (set.error.code === "session-busy") return "busy";
  rt.logger.warn("fix round effort not set", {
    changeId: d.build.changeId,
    unitId: d.build.unitId,
    sessionId: session.id,
    code: set.error.code,
  });
  return "done";
}

/**
 * Performs what is missing for the round's task to reach its implementer: open or reattach the
 * session, set the effort, enqueue the task. Repeating it sends nothing twice.
 */
export async function deliverTask(rt: LoopRuntime, d: Delivery): Promise<Delivered> {
  const { build, state } = d;
  let session = await latestSession(rt, build, state.taskId);
  if (session === undefined) {
    const opened = await openSession(rt, d);
    if (opened !== "opened") return { kind: opened };
    session = await latestSession(rt, build, state.taskId);
    if (session === undefined) throw new Error("the opened implementer session is not stored");
  }
  if (session.state === "resting" && !(await rt.sessions.reattach(session.id)).ok) {
    return { kind: "lost" };
  }
  const round = { taskId: state.taskId, run: build.run, round: state.round };
  const key = inputKeys.unitTask(round);
  const memo = `${key}:${session.id}`;
  if (rt.delivered.has(memo)) return { kind: "delivered", session };
  const attempts = await readRepo(rt).attemptsOfUnit(build.unitId);
  if (!isFresh(d, attempts) && (await raiseEffort(rt, d, session)) === "busy") {
    return { kind: "busy" };
  }
  const sent = await rt.sessions.enqueue(session.id, {
    projectId: build.projectId,
    class: "instruction",
    text: await taskText(rt, d, attempts),
    key,
  });
  if (!sent.ok) throw new Error(`implementer task refused: ${sent.error.code}`);
  rt.delivered.add(memo);
  return { kind: "delivered", session };
}
