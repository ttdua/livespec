import { ok } from "@livespec/contracts";
import type { SessionRecord } from "../store/index.ts";
import { assemble } from "./assemble.ts";
import type { PoolCore } from "./context.ts";
import { scheduleDelivery } from "./delivery.ts";
import { endSession } from "./ending.ts";
import { reopen } from "./reopen.ts";
import { tracedCommand } from "./traced.ts";
import { interruptLeftTurns } from "./turn-log.ts";
import { watchSession } from "./watch.ts";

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
  const assembled = await assemble(core, { rec, agent, model, effort }, origin);
  if (!assembled.ok) {
    await failResume(core, rec, assembled.error.code);
    return;
  }
  const { preamble: _preamble, ...request } = assembled.value.request;
  const resumed = await deps.port.resume({ ...request, agentSessionId });
  if (!resumed.ok) {
    await failResume(core, rec, resumed.error.code);
    return;
  }
  await deps.repo.setState(rec.id, "idle");
  await interruptLeftTurns(core, rec.id);
  watchSession(core, rec.id, assembled.value.secrets);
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

/** Brings the stored sessions back after a restart; each is handled on its own chain. */
export async function recoverSessions(core: PoolCore, origin: string): Promise<void> {
  const { deps } = core;
  deps.origin.set(origin);
  await tracedCommand(deps.tracer, "resume", {}, async (span) => {
    const stored = await deps.repo.listByStates(["pending", "starting", "idle", "running"]);
    span.setAttribute("sessions.count", stored.length);
    await Promise.all(
      stored.map((rec) =>
        core.serial.run(rec.id, async () => {
          if (rec.state === "pending") {
            core.scheduler.requestLaunch(rec.id);
          } else if (rec.state === "starting") {
            await failAndReopen(core, rec);
          } else {
            await resumeOne(core, rec, origin);
          }
        }),
      ),
    );
    core.kick();
    return ok(undefined);
  });
}
