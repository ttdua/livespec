import { domainError, err, ok, type DomainError, type SessionId } from "@livespec/contracts";
import { isLive } from "../domain/session.ts";
import type { SessionRecord } from "../store/index.ts";
import { appendUpdate } from "./activity-log.ts";
import { assemble } from "./assemble.ts";
import type { PoolCore } from "./context.ts";
import { scheduleDelivery } from "./delivery.ts";
import { endSession } from "./ending.ts";
import type { Decided } from "./intents.ts";
import { decideLaunch } from "./launch-decision.ts";
import type { ServeOutcome } from "./scheduler.ts";
import { moveTo } from "./state.ts";
import { tracedCommand } from "./traced.ts";
import { watchSession } from "./watch.ts";

type Outcome = ServeOutcome | { readonly failed: string };

/** What a launch has done so far that a failure must undo. */
type Progress = { agentCreated: boolean };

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

/** The decision of this launch: kept from an earlier wait, or asked once and kept. */
async function decisionFor(core: PoolCore, rec: SessionRecord): Promise<Decided | undefined> {
  const intent = core.intents.get(rec.id);
  if (intent.decided !== undefined) return intent.decided;
  const decided = await decideLaunch(core, rec, intent);
  if (decided !== undefined) core.intents.keepDecision(rec.id, decided);
  return decided;
}

/** Everything after the slot is held and the session is `starting`; a failure result ends it as failed. */
async function startAgent(
  core: PoolCore,
  starting: SessionRecord,
  decided: Decided,
  origin: string,
  progress: Progress,
): Promise<Outcome> {
  const { deps } = core;
  const agent = (await deps.pools.listAgents()).find((a) => a.id === decided.model.agentId);
  if (agent === undefined) return { failed: "unavailable" };
  const intent = core.intents.get(starting.id);
  const assembled = await assemble(
    core,
    { rec: starting, agent, model: decided.model, effort: decided.effort, intent },
    origin,
  );
  if (!assembled.ok) return { failed: assembled.error.code };
  const handle = await deps.port.create(assembled.value.request);
  if (handle.ok) progress.agentCreated = true;
  if (core.flags.disposed) {
    // The pool is going away: the agent session just created must not outlive it.
    if (handle.ok) await deps.port.close(starting.id);
    return "served";
  }
  if (!handle.ok) return { failed: "unavailable" };
  const now = await deps.repo.find(starting.id);
  if (now?.state !== "starting") {
    await deps.port.close(starting.id);
    deps.tokens.revoke(starting.id);
    deps.pools.slots.release(starting.id);
    return "dropped";
  }
  await deps.repo.setLaunch(starting.id, {
    agentId: agent.id,
    modelId: decided.model.modelId,
    effort: decided.effort,
    agentSessionId: handle.value.agentSessionId,
  });
  const launched = { ...starting, model: decided.model, effort: decided.effort, agentId: agent.id };
  watchSession(core, starting.id);
  for (const message of assembled.value.warnings) {
    await appendUpdate(core, launched, { kind: "warning", message });
  }
  await created(core, launched);
  core.intents.forget(starting.id);
  return "served";
}

async function launchSession(
  core: PoolCore,
  rec: SessionRecord,
  origin: string,
  progress: Progress,
): Promise<Outcome> {
  const { deps } = core;
  const decided = await decisionFor(core, rec);
  if (decided === undefined) return "waiting";
  const slot = await deps.pools.slots.acquire({
    sessionId: rec.id,
    model: decided.model,
    role: rec.role,
    purpose: "work",
  });
  if (!slot.ok) return "waiting";
  let starting: SessionRecord | undefined;
  try {
    starting = await moveTo(core, rec, "launch");
    if (starting === undefined) {
      deps.pools.slots.release(rec.id);
      return "dropped";
    }
    return await startAgent(core, starting, decided, origin, progress);
  } catch (error) {
    deps.logger.warn("session launch threw", { sessionId: rec.id, error: errorName(error) });
    return { failed: "unavailable" };
  }
}

const errorName = (error: unknown): string => (error instanceof Error ? error.name : "unknown");

/**
 * Ends a launch that failed after the slot was held: the agent session is closed when it was
 * created, then slot, token and state are released. When even that cannot be stored the session
 * stays `starting`; the next start's recovery fails and reopens it, so only a code is logged here.
 */
async function failLaunch(
  core: PoolCore,
  rec: SessionRecord,
  code: string,
  progress: Progress,
): Promise<void> {
  const { deps } = core;
  deps.logger.warn("session launch failed", { sessionId: rec.id, code });
  try {
    if (progress.agentCreated) await deps.port.close(rec.id);
    const current = (await deps.repo.find(rec.id)) ?? rec;
    await endSession(core, current, { event: "launch-failed", reason: "failed" });
  } catch (error) {
    deps.pools.slots.release(rec.id);
    deps.tokens.revoke(rec.id);
    deps.logger.warn("session launch failure not stored", {
      sessionId: rec.id,
      error: errorName(error),
    });
  }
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
      async (): Promise<
        { ok: true; value: ServeOutcome } | { ok: false; error: DomainError<string> }
      > => {
        const progress: Progress = { agentCreated: false };
        const outcome = await launchSession(core, rec, origin, progress);
        if (typeof outcome === "string") return ok(outcome);
        await failLaunch(core, rec, outcome.failed, progress);
        return err(domainError(outcome.failed, "the agent session could not be created"));
      },
    );
    return result.ok ? result.value : "served";
  });
}
