import type { DomainError, Span } from "@livespec/contracts";
import { isDeepStrictEqual } from "node:util";
import { NEW_COUNTERS, type Build, type BuildState } from "../domain/build.ts";
import type { LoopReceipt, LoopUnit } from "../domain/facts.ts";
import { afterFinish, refusedFinish } from "../domain/finish-result.ts";
import { inputKeys } from "../domain/input-keys.ts";
import { endBuild, type BuildOutcome } from "./build-end.ts";
import { isOpen, latestSession, readFacts, stopOf, type BuildFacts } from "./build-facts.ts";
import { activeState, putBuildState, readRepo } from "./build-store.ts";
import type { LoopRuntime } from "./deps.ts";
import { sentBackText } from "./message-text.ts";

type Finishing = Extract<BuildState, { kind: "finishing" }>;
type Step = { readonly build: Build; readonly state: Finishing; readonly span: Span };
type Next = "again" | "wait";

const end = (rt: LoopRuntime, s: Step, outcome: BuildOutcome, unit: LoopUnit | undefined) =>
  endBuild(rt, s.build, outcome, { unit, span: s.span });

const halt = (rt: LoopRuntime, s: Step, reason: string, unit: LoopUnit | undefined) =>
  end(rt, s, { kind: "halted", reason }, unit);

const recorded = (unit: LoopUnit | undefined, startSeq: number): LoopReceipt | undefined =>
  unit?.receipts.find((r) => r.kind === "finish" && r.seq > startSeq);

/** What a stored finish receipt leads to; a stop wins over any receipt that is not green. */
async function afterReceipt(
  rt: LoopRuntime,
  s: Step,
  receipt: LoopReceipt,
  facts: BuildFacts,
): Promise<Next> {
  const { unit } = facts;
  const stop = await stopOf(rt, s.build, facts);
  if (receipt.outcome === "green") {
    return end(rt, s, { kind: "green", stopped: stop !== undefined }, unit);
  }
  if (stop !== undefined) return halt(rt, s, stop, unit);
  if (unit === undefined) return "wait";
  const next = afterFinish({ receipt, unitStatus: unit.status });
  if (next === "stuck") return end(rt, s, { kind: "stuck" }, unit);
  if (next === "verify-cannot-run") return halt(rt, s, next, unit);
  const round = unit.roundsUsed + 1;
  await putBuildState(rt, s.build, { kind: "starting", round, counters: NEW_COUNTERS });
  return "again";
}

/** Gives the refusal to the implementer, using no round. */
async function sendBack(
  rt: LoopRuntime,
  s: Step,
  refusal: DomainError<string>,
  unit: LoopUnit | undefined,
): Promise<Next> {
  const { build, state } = s;
  const { sessionId, taskId, round, counters } = state;
  if (sessionId === undefined || taskId === undefined) return halt(rt, s, refusal.code, unit);
  const target = await latestSession(rt, build, taskId);
  if (target !== undefined && target.state !== "failed") {
    const sent = await rt.sessions.enqueue(target.id, {
      projectId: build.projectId,
      class: "instruction",
      text: sentBackText(refusal),
      key: inputKeys.sentBack({ taskId, run: build.run, round }, counters.sentBack),
    });
    if (!sent.ok) return halt(rt, s, refusal.code, unit);
  }
  await putBuildState(rt, build, {
    kind: "building",
    round,
    sessionId,
    taskId,
    reported: false,
    counters: { ...counters, sentBack: counters.sentBack + 1 },
  });
  return "again";
}

async function unitClean(rt: LoopRuntime, s: Step, unit: LoopUnit | undefined): Promise<boolean> {
  if (unit === undefined) return true;
  const worktree = await rt.units.worktree(s.build.changeId, unit.name);
  return !worktree.ok || worktree.value.clean;
}

async function afterRefusal(
  rt: LoopRuntime,
  s: Step,
  refusal: DomainError<string>,
  facts: BuildFacts,
): Promise<Next> {
  if (refusal.code === "cancelled") return "wait";
  const { unit } = facts;
  const stop = await stopOf(rt, s.build, facts);
  if (stop !== undefined) return halt(rt, s, stop, unit);
  const answer = refusedFinish({
    code: refusal.code,
    unitClean: await unitClean(rt, s, unit),
    sentBack: s.state.counters.sentBack,
  });
  if (answer === "send-back") return sendBack(rt, s, refusal, unit);
  if (answer === "wait" || answer === "keep") return "wait";
  return halt(rt, s, "stop" in answer ? answer.stop : answer.halt, unit);
}

/** The build as stored now, when it is still the same finish; a stop may have been recorded. */
async function reload(rt: LoopRuntime, s: Step): Promise<Step | undefined> {
  const build = await readRepo(rt).build(s.build.unitId);
  if (build === undefined || build.run !== s.build.run) return undefined;
  const state = activeState(build);
  if (state?.kind !== "finishing") return undefined;
  const { stop: _current, ...stored } = state;
  const { stop: _queued, ...expected } = s.state;
  if (!isDeepStrictEqual(stored, expected)) return undefined;
  return { build, state, span: s.span };
}

/** Whether no agent turn of the implementer is running or about to start. */
async function implementerQuiet(rt: LoopRuntime, s: Step): Promise<boolean> {
  const { taskId } = s.state;
  if (taskId === undefined) return true;
  const session = await latestSession(rt, s.build, taskId);
  return session === undefined || !isOpen(session) || rt.sessions.isQuiet(session.id);
}

/** One finish of the change at a time: the build is read again just before the units service. */
async function runFinish(rt: LoopRuntime, queued: Step): Promise<Next> {
  if (rt.signal.aborted) return "wait";
  const s = await reload(rt, queued);
  if (s === undefined) return "again";
  const facts = await readFacts(rt, s.build);
  const stop = await stopOf(rt, s.build, facts);
  if (stop !== undefined) return halt(rt, s, stop, facts.unit);
  if (facts.change?.paused !== false || !(await implementerQuiet(rt, s))) return "wait";
  const last = await reload(rt, s);
  if (last === undefined || last.state.stop !== s.state.stop) return "again";
  const { sessionId } = s.state;
  const finished = await rt.units.finish(s.build.unitId, {
    ...(sessionId ? { sessionId } : {}),
    signal: rt.signal,
  });
  const after = await reload(rt, s);
  if (after === undefined) return "again";
  const now = await readFacts(rt, after.build);
  if (!finished.ok) return afterRefusal(rt, after, finished.error, now);
  return afterReceipt(rt, after, finished.value, now);
}

/** The step of a finishing build; a finish whose receipt is stored is not run again. */
export async function finishRound(
  rt: LoopRuntime,
  build: Build,
  state: Finishing,
  span: Span,
): Promise<Next> {
  const s = { build, state, span };
  const facts = await readFacts(rt, build);
  const receipt = recorded(facts.unit, state.startSeq);
  if (receipt !== undefined) return afterReceipt(rt, s, receipt, facts);
  const stop = await stopOf(rt, build, facts);
  if (stop !== undefined) return halt(rt, s, stop, facts.unit);
  if (facts.change?.paused !== false) return "wait";
  return rt.finishes.run(build.changeId, () => runFinish(rt, s));
}
