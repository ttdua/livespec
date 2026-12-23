import { domainError, err, ok, type Async, type SessionId } from "@livespec/contracts";
import { isOver } from "../domain/session.ts";
import type { SessionRecord } from "../store/index.ts";
import { assemble } from "./assemble.ts";
import type { PoolCore } from "./context.ts";
import { scheduleDelivery } from "./delivery.ts";
import { endSession } from "./ending.ts";
import { openAgent } from "./opening.ts";
import {
  isReadOnly,
  reopenPlace,
  warnFolderNotReady,
  warnNoSandbox,
  type SessionPlace,
} from "./read-only.ts";
import { reopen } from "./reopen.ts";
import { tracedCommand } from "./traced.ts";
import { interruptLeftTurns } from "./turn-log.ts";
import { watchSession } from "./watch.ts";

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
  if (!place.ok) await warnFolderNotReady(core, rec, place.error.message);
  return place;
}

async function resumeOne(core: PoolCore, rec: SessionRecord, origin: string): Promise<void> {
  const { deps } = core;
  const agentId = rec.agentId;
  const model = rec.model;
  const effort = rec.effort;
  const agentSessionId = rec.agentSessionId;
  if (agentId === null || model === null || effort === null || agentSessionId === null) {
    await failResume(core, rec, "incomplete-row");
    return;
  }
  const agent = (await deps.pools.listAgents()).find((a) => a.id === agentId);
  if (agent === undefined) {
    await failResume(core, rec, "agent-missing");
    return;
  }
  const place = await resumePlace(core, rec);
  if (!place.ok) {
    await failResume(core, rec, place.error.code);
    return;
  }
  const assembled = await assemble(core, { rec, agent, model, effort, place: place.value }, origin);
  if (!assembled.ok) {
    await failResume(core, rec, assembled.error.code);
    return;
  }
  const { preamble: _preamble, ...request } = assembled.value.request;
  const resumed = await openAgent(core, rec.id, () =>
    deps.port.resume({ ...request, agentSessionId }),
  );
  if (resumed === "called-off") return;
  if (!resumed.ok) {
    await failResume(core, rec, resumed.error.code);
    return;
  }
  await deps.repo.setState(rec.id, "idle");
  await interruptLeftTurns(core, rec.id);
  watchSession(core, rec.id);
  await deps.delivery.requeue(rec.id);
  void scheduleDelivery(core, rec.id);
}

/** A session that cannot be resumed, for whatever reason, becomes `failed`; its Inputs stay. */
async function failResume(core: PoolCore, rec: SessionRecord, code: string): Promise<void> {
  core.deps.logger.warn("session resume failed", { sessionId: rec.id, code });
  await endSession(core, rec, { event: "agent-exited", reason: "failed" });
}

/**
 * A session that was `starting` is failed and replaced by a pending successor. The successor is
 * stored first so `session.ended` listeners already see it; a failed `reopen` (it logs) still ends the session.
 */
async function failAndReopen(core: PoolCore, rec: SessionRecord): Promise<void> {
  await reopen(core, rec, rec.generation === null ? null : rec.generation + 1);
  await endSession(core, rec, { event: "launch-failed", reason: "failed" });
}

/** Brings back one session as it is stored now, unless it is over or was launched by this pool. */
async function recoverOne(core: PoolCore, s: SessionId, origin: string): Promise<void> {
  const rec = await core.deps.repo.find(s);
  if (rec === undefined || isOver(rec.state) || core.launched.has(s)) return;
  if (rec.state === "pending") {
    core.scheduler.requestLaunch(s);
  } else if (rec.state === "starting") {
    await failAndReopen(core, rec);
  } else {
    await resumeOne(core, rec, origin);
  }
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
    const stored = await deps.repo.listByStates(["pending", "starting", "idle", "running"]);
    span.setAttribute("sessions.count", stored.length);
    await Promise.all(
      stored.map(({ id }) => core.serial.run(id, () => recoverOne(core, id, origin))),
    );
    core.kick();
    return ok(undefined);
  });
}
