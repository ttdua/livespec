import { errorCode, errorName } from "../error-name.ts";
import { domainError, err, ok, type Async, type SessionId } from "@livespec/contracts";
import { isNumberedRole } from "../domain/role.ts";
import { isLive, isOver } from "../domain/session.ts";
import type { PoolSessionState } from "../domain/values.ts";
import type { SessionRecord } from "../store/index.ts";
import { assemble } from "./assemble.ts";
import type { PoolCore } from "./context.ts";
import { continueCutTurn } from "./cut-turn.ts";
import { scheduleDelivery } from "./delivery.ts";
import { endSession } from "./ending.ts";
import { gatherUnread } from "./gather.ts";
import { isWorkOpen } from "./open-work.ts";
import { isCalledOff, openAgent } from "./opening.ts";
import {
  appendPlaceWarnings,
  isReadOnly,
  objectionTo,
  reopenPlace,
  warnFolderNotReady,
  warnNoSandbox,
  warnRefusedStart,
  type SessionPlace,
} from "./read-only.ts";
import { reopen } from "./reopen.ts";
import { hasLostRole } from "./role-holders.ts";
import { moveTo, resumed } from "./state.ts";
import { tracedCommand } from "./traced.ts";
import { interruptLeftTurns } from "./turn-log.ts";
import { watchSession, workingDirectoryOf } from "./watch.ts";

/** Where the session resumes; a read-only one that cannot be locked in there gets a warning row. */
async function resumePlace(
  core: PoolCore,
  rec: SessionRecord,
): Async<SessionPlace, "no-sandbox" | "scratch-failed"> {
  if (isReadOnly(rec)) {
    const sandbox = await core.deps.sandbox.check();
    if (!sandbox.ok) {
      await warnNoSandbox(core, rec, sandbox.reason);
      return err(domainError("no-sandbox", sandbox.reason));
    }
  }
  const place = await reopenPlace(core, rec);
  if (!place.ok) {
    await warnFolderNotReady(core, rec, place.error.message);
    return place;
  }
  const refused = await objectionTo(core, rec, place.value);
  if (refused !== undefined) return err(domainError("no-sandbox", refused));
  await appendPlaceWarnings(core, rec, place.value);
  return place;
}

/** `called-off`: the session was stopped or the pool disposed meanwhile; it is left as stored. */
export type ResumeOutcome = "resumed" | "failed" | "called-off";

/**
 * Resumes the agent session of a stored session and makes it `idle`, or `failed` when it cannot be
 * resumed. A cut turn's signal is queued before `idle` is stored; rejects when a step cannot be
 * completed, leaving the session to `failBroken`. Call only under the session's serial chain.
 */
export async function resumeOne(
  core: PoolCore,
  rec: SessionRecord,
  origin: string,
): Promise<ResumeOutcome> {
  const { deps } = core;
  const agentId = rec.agentId;
  const model = rec.model;
  const effort = rec.effort;
  const agentSessionId = rec.agentSessionId;
  if (agentId === null || model === null || effort === null || agentSessionId === null) {
    await failResume(core, rec, "incomplete-row");
    return "failed";
  }
  const agent = (await deps.pools.listAgents()).find((a) => a.id === agentId);
  if (agent === undefined) {
    await failResume(core, rec, "agent-missing");
    return "failed";
  }
  const place = await resumePlace(core, rec);
  if (!place.ok) {
    await failResume(core, rec, place.error.code);
    return "failed";
  }
  const assembled = await assemble(core, { rec, agent, model, effort, place: place.value }, origin);
  if (!assembled.ok) {
    await failResume(core, rec, assembled.error.code);
    return "failed";
  }
  const { preamble: _preamble, ...request } = assembled.value.request;
  const cwd = await workingDirectoryOf(core, rec.id, request.cwd);
  const handle = await openAgent(core, rec.id, agentId, () =>
    deps.port.resume({ ...request, agentSessionId }),
  );
  if (handle === "called-off") return handle;
  if (!handle.ok) {
    await warnRefusedStart(core, rec, handle.error);
    await failResume(core, rec, handle.error.code);
    return "failed";
  }
  await interruptLeftTurns(core, rec.id);
  watchSession(core, rec.id, request, cwd);
  await deps.delivery.requeue(rec.id);
  await continueCutTurn(core, rec);
  if (rec.state === "resting") await moveTo(core, rec, "reattach");
  else await resumed(core, rec);
  void scheduleDelivery(core, rec.id);
  return "resumed";
}

/** A session that cannot be resumed, for whatever reason, becomes `failed`; its Inputs stay. */
export async function failResume(core: PoolCore, rec: SessionRecord, code: string): Promise<void> {
  core.deps.logger.warn("session resume failed", { sessionId: rec.id, code });
  await endSession(core, rec, { event: "agent-exited", reason: "failed" });
}

/**
 * Ends a session an operation broke off on as `failed`, when `applies` to its stored state, and
 * closes its agent session. Never rejects; what cannot be stored or closed is logged. Call only
 * under the session's serial chain.
 */
export async function failBroken(
  core: PoolCore,
  s: SessionId,
  applies: (state: PoolSessionState) => boolean,
): Promise<void> {
  const { deps } = core;
  try {
    const rec = await deps.repo.find(s);
    if (rec === undefined || !applies(rec.state)) return;
    await endSession(core, rec, { event: "agent-exited", reason: "failed" });
  } catch (error) {
    deps.logger.warn("broken session not ended", { sessionId: s, error: errorName(error) });
  }
  try {
    await deps.port.close(s);
  } catch (error) {
    deps.logger.warn("agent session close failed", { sessionId: s, error: errorName(error) });
  }
}

/**
 * Fails a session that was `starting`. A main or Shaping session is left for the app start to
 * replace; any other gets a pending successor, stored first so `session.ended` listeners already
 * see it. A failed `reopen` (it logs) still ends the session.
 */
async function failStarting(core: PoolCore, rec: SessionRecord): Promise<void> {
  if (!isNumberedRole(rec.role)) await reopen(core, rec);
  await endSession(core, rec, { event: "launch-failed", reason: "failed" });
}

function isBroughtUp(core: PoolCore, s: SessionId): boolean {
  return core.launched.has(s) || core.live.get(s) !== undefined;
}

/**
 * Brings back one session as it is stored now. One that is over or already brought up by this pool
 * is left alone, one of closed work or whose role another session holds is closed, and a holder
 * first gets the Inputs a stop of the app left with its predecessors. Call only under the session's
 * serial chain.
 */
async function recoverOne(core: PoolCore, s: SessionId, origin: string): Promise<void> {
  const rec = await core.deps.repo.find(s);
  if (rec === undefined || isOver(rec.state) || isBroughtUp(core, s)) return;
  if (!(await isWorkOpen(core, s, rec)) || (await hasLostRole(core.deps.repo, rec))) {
    await endSession(core, rec, { event: "stop", reason: "closed" });
    return;
  }
  if (rec.state === "starting") {
    await failStarting(core, rec);
    return;
  }
  await gatherUnread(core, s);
  if (rec.state === "pending") core.scheduler.requestLaunch(s);
  else if (rec.state !== "resting") await resumeOne(core, rec, origin);
}

/**
 * One session's failure is logged, ends that session as `failed` and does not cut the recovery of
 * the others short.
 */
function recoverLogged(core: PoolCore, s: SessionId, origin: string): Promise<void> {
  return core.serial.run(s, async () => {
    const broughtUp = isBroughtUp(core, s);
    try {
      await recoverOne(core, s, origin);
    } catch (error) {
      core.deps.logger.warn("session recovery failed", {
        sessionId: s,
        error: errorName(error),
        code: errorCode(error),
      });
      if (!broughtUp && !isCalledOff(core, s)) await failBroken(core, s, isLive);
    }
  });
}

/** Whether the scratch folder of `s` is still in use, by the state stored now. */
async function keepsScratch(core: PoolCore, s: SessionId): Promise<boolean> {
  const rec = await core.deps.repo.find(s);
  return rec !== undefined && !isOver(rec.state);
}

/**
 * Brings the stored sessions back after a restart, each on its own chain, and starts sweeping
 * leftover scratch folders without waiting for it.
 */
export async function recoverSessions(core: PoolCore, origin: string): Promise<void> {
  const { deps } = core;
  deps.origin.set(origin);
  core.removals.track(deps.scratch.sweep((s) => keepsScratch(core, s)));
  await tracedCommand(deps.tracer, "resume", {}, async (span) => {
    const stored = await deps.repo.listByStates([
      "pending",
      "starting",
      "idle",
      "running",
      "resting",
    ]);
    span.setAttribute("sessions.count", stored.length);
    await Promise.all(stored.map(({ id }) => recoverLogged(core, id, origin)));
    core.kick();
    return ok(undefined);
  });
}
