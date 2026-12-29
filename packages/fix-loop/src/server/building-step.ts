import { isDeepStrictEqual } from "node:util";
import type { Span } from "@livespec/contracts";
import { MAX_REPLACED, type Build, type BuildState, type RoundCounters } from "../domain/build.ts";
import type { LoopSession, LoopUnit } from "../domain/facts.ts";
import { inputKeys } from "../domain/input-keys.ts";
import { endBuild } from "./build-end.ts";
import { latestSession, readFacts, stopOf } from "./build-facts.ts";
import { putBuildState, readRepo, replaceBuild } from "./build-store.ts";
import { deliverTask } from "./deliver-task.ts";
import type { LoopRuntime } from "./deps.ts";
import { unitReminder } from "./message-text.ts";
import { roundAttempt, startSeqOf } from "./round-records.ts";
import { roundSession } from "./round-session.ts";

type Building = Extract<BuildState, { kind: "building" }>;
type Step = { readonly build: Build; readonly state: Building; readonly span: Span };

const halt = (rt: LoopRuntime, s: Step, unit: LoopUnit | undefined, reason: string) =>
  endBuild(rt, s.build, { kind: "halted", reason }, { unit, span: s.span });

/** Reserves the session that follows a lost one; the round number stays. */
async function moveToNewSession(
  rt: LoopRuntime,
  s: Step,
  counters: RoundCounters,
): Promise<"again"> {
  const { build, state } = s;
  const attempts = await readRepo(rt).attemptsOfUnit(build.unitId);
  const { round } = state;
  const session = await roundSession(rt, { build, round, attempts, reuse: false });
  const next = { ...state, ...session, reported: false, counters };
  const attempt = roundAttempt(rt, build, round, session);
  await replaceBuild(rt, build, { ...build, state: next }, { attempt });
  return "again";
}

/** A dead session is replaced, up to the limit of one round. */
async function replaceDead(rt: LoopRuntime, s: Step, unit: LoopUnit | undefined): Promise<"again"> {
  const { counters } = s.state;
  if (counters.replaced >= MAX_REPLACED) return halt(rt, s, unit, "session-lost");
  return moveToNewSession(rt, s, { ...counters, replaced: counters.replaced + 1, asked: false });
}

/** What a quiet implementer leads to: the finish, a wait, one reminder, then a halt. */
async function afterTurn(
  rt: LoopRuntime,
  s: Step,
  session: LoopSession,
  unit: LoopUnit,
): Promise<"again" | "wait"> {
  const { build, state } = s;
  const noNote = rt.notes.watch(build.unitId);
  if (!(await rt.sessions.isQuiet(session.id))) return "wait";
  if (!isDeepStrictEqual(await readRepo(rt).build(build.unitId), build)) return "again";
  if (!noNote()) return "wait";
  const { round, counters, taskId } = state;
  if (state.reported) {
    const finishing = { kind: "finishing", round, counters, startSeq: startSeqOf(unit) } as const;
    await putBuildState(rt, build, { ...finishing, sessionId: session.id, taskId });
    return "again";
  }
  if (counters.asked) return "wait";
  if (counters.reminded) return halt(rt, s, unit, "no-report");
  const sent = await rt.sessions.enqueue(session.id, {
    projectId: build.projectId,
    class: "instruction",
    text: unitReminder(),
    key: inputKeys.unitReminder({ taskId, run: build.run, round }),
  });
  if (!sent.ok) throw new Error(`implementer reminder refused: ${sent.error.code}`);
  await putBuildState(rt, build, { ...state, counters: { ...counters, reminded: true } });
  return "again";
}

/** The step of a building build: stop, replacement, delivery of the task, end of a turn. */
export async function buildingStep(
  rt: LoopRuntime,
  build: Build,
  state: Building,
  span: Span,
): Promise<"again" | "wait"> {
  const s = { build, state, span };
  const facts = await readFacts(rt, build);
  const { change, unit } = facts;
  const stop = await stopOf(rt, build, facts);
  if (stop !== undefined) return halt(rt, s, unit, stop);
  if (change === undefined || unit === undefined) return "wait";
  const latest = await latestSession(rt, build, state.taskId);
  if (latest?.state === "failed") return replaceDead(rt, s, unit);
  if (change.paused) return "wait";
  let session = latest;
  if (!state.reported || session === undefined) {
    const delivered = await deliverTask(rt, { build, state, change, unit, span });
    if (delivered.kind === "workspace-failed") return halt(rt, s, unit, "workspace-failed");
    if (delivered.kind === "work-closed") return halt(rt, s, unit, "change-closed");
    if (delivered.kind === "busy") return "wait";
    if (delivered.kind === "lost") return moveToNewSession(rt, s, state.counters);
    session = delivered.session;
  }
  return afterTurn(rt, s, session, unit);
}
