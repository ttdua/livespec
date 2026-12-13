import { type SessionId } from "@livespec/contracts";
import { isLive } from "../domain/session.ts";
import type { SessionRecord } from "../store/index.ts";
import { appendUpdate } from "./activity-log.ts";
import { assemble } from "./assemble.ts";
import type { PoolCore } from "./context.ts";
import { scheduleDelivery } from "./delivery.ts";
import { endSession } from "./ending.ts";
import { decideLaunch } from "./launch-decision.ts";
import type { ServeOutcome } from "./scheduler.ts";
import { moveTo } from "./state.ts";
import { tracedCommand } from "./traced.ts";
import { err, domainError, ok } from "@livespec/contracts";
import { watchSession } from "./watch.ts";

async function created(core: PoolCore, rec: SessionRecord): Promise<void> {
  const { deps } = core;
  const current = await deps.repo.find(rec.id);
  if (current === undefined || !isLive(current.state) || core.flags.disposed) return;
  deps.pools.slots.release(rec.id);
  await moveTo(core, current, "created");
  if (rec.model !== null && rec.effort !== null) {
    await core.events.created(rec, { role: rec.role, model: rec.model, effort: rec.effort });
  }
  void scheduleDelivery(core, rec.id);
  core.kick();
}

async function launchSession(core: PoolCore, rec: SessionRecord, origin: string) {
  const { deps } = core;
  const intent = core.intents.get(rec.id);
  const decided = await decideLaunch(core, rec, intent);
  if (decided === undefined) return "waiting" as const;
  const slot = await deps.pools.slots.acquire({
    sessionId: rec.id,
    model: decided.model,
    role: rec.role,
    purpose: "work",
  });
  if (!slot.ok) return "waiting" as const;
  const starting = await moveTo(core, rec, "launch");
  if (starting === undefined) {
    deps.pools.slots.release(rec.id);
    return "dropped" as const;
  }
  const agents = await deps.pools.listAgents();
  const agent = agents.find((a) => a.id === decided.model.agentId);
  const failed = async (code: string): Promise<"served"> => {
    deps.logger.warn("session launch failed", { sessionId: rec.id, code });
    await endSession(core, starting, { event: "launch-failed", reason: "failed" });
    return "served";
  };
  if (agent === undefined) return failed("unavailable");
  const assembled = await assemble(
    core,
    { rec, agent, model: decided.model, effort: decided.effort, intent },
    origin,
  );
  if (!assembled.ok) return failed(assembled.error.code);
  const handle = await deps.port.create(assembled.value.request);
  if (core.flags.disposed) return "served" as const;
  if (!handle.ok) return failed("unavailable");
  const now = await deps.repo.find(rec.id);
  if (now?.state !== "starting") {
    await deps.port.close(rec.id);
    deps.tokens.revoke(rec.id);
    deps.pools.slots.release(rec.id);
    return "dropped" as const;
  }
  await deps.repo.setLaunch(rec.id, {
    agentId: agent.id,
    modelId: decided.model.modelId,
    effort: decided.effort,
    agentSessionId: handle.value.agentSessionId,
  });
  const launched = { ...starting, model: decided.model, effort: decided.effort, agentId: agent.id };
  watchSession(core, rec.id);
  for (const message of assembled.value.warnings) {
    await appendUpdate(core, launched, { kind: "warning", message });
  }
  await created(core, launched);
  core.intents.forget(rec.id);
  return "served" as const;
}

/** Serves one waiting launch under the session's chain; waits while there is no origin, model or slot. */
export function serveLaunch(core: PoolCore, s: SessionId): Promise<ServeOutcome> {
  return core.serial.run(s, async () => {
    const { deps } = core;
    if (core.flags.disposed) return "dropped";
    const rec = await deps.repo.find(s);
    if (rec?.state !== "pending") return "dropped";
    const origin = deps.origin.get();
    if (origin === undefined) return "waiting";
    const result = await tracedCommand(
      deps.tracer,
      "launch",
      { "session.id": s, "session.role": rec.role },
      async (span) => {
        try {
          const outcome = await launchSession(core, rec, origin);
          return outcome === "served" && (await deps.repo.find(s))?.state === "failed"
            ? err(domainError("unavailable", "the agent session could not be created"))
            : ok(outcome);
        } finally {
          span.setAttribute("session.launch", "done");
        }
      },
    );
    return result.ok ? result.value : "served";
  });
}
