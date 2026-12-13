import type { SessionRecord } from "../store/index.ts";
import { assemble } from "./assemble.ts";
import type { PoolCore } from "./context.ts";
import { scheduleDelivery } from "./delivery.ts";
import { endSession } from "./ending.ts";
import { launchOrderOf } from "./open.ts";
import { reopen } from "./reopen.ts";
import { tracedCommand } from "./traced.ts";
import { ok } from "@livespec/contracts";
import { watchSession } from "./watch.ts";

async function resumeOne(core: PoolCore, rec: SessionRecord, origin: string): Promise<void> {
  const { deps } = core;
  const failed = async (code: string) => {
    deps.logger.warn("session resume failed", { sessionId: rec.id, code });
    await endSession(core, rec, { event: "launch-failed", reason: "failed" }).catch(
      () => undefined,
    );
  };
  const agentId = rec.agentId;
  const model = rec.model;
  const effort = rec.effort;
  const agentSessionId = rec.agentSessionId;
  if (agentId === null || model === null || effort === null || agentSessionId === null) {
    await forceFail(core, rec);
    return;
  }
  const agent = (await deps.pools.listAgents()).find((a) => a.id === agentId);
  if (agent === undefined) {
    await forceFail(core, rec);
    return;
  }
  const assembled = await assemble(core, { rec, agent, model, effort, intent: {} }, origin);
  if (!assembled.ok) {
    await forceFail(core, rec);
    return;
  }
  const { preamble: _preamble, ...request } = assembled.value.request;
  const resumed = await deps.port.resume({ ...request, agentSessionId });
  if (!resumed.ok) {
    await failed(resumed.error.code);
    return;
  }
  await deps.repo.setState(rec.id, "idle");
  watchSession(core, rec.id);
  await deps.delivery.requeue(rec.id);
  void scheduleDelivery(core, rec.id);
}

/** A stored session that cannot even be assembled again fails like a refused resume. */
async function forceFail(core: PoolCore, rec: SessionRecord): Promise<void> {
  core.deps.logger.warn("session cannot be resumed", { sessionId: rec.id });
  await endSession(core, rec, { event: "agent-exited", reason: "failed" });
}

/** A session that was `starting` is failed and replaced by a pending successor. */
async function failAndReopen(core: PoolCore, rec: SessionRecord): Promise<void> {
  await endSession(core, rec, { event: "launch-failed", reason: "failed" });
  await reopen(core, rec, rec.generation === null ? null : rec.generation + 1);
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
            core.scheduler.requestLaunch(rec.id, launchOrderOf(rec));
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
