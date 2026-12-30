import { errorCode, errorName } from "../error-name.ts";
import {
  domainError,
  err,
  ok,
  type AgentId,
  type DomainError,
  type SessionId,
  sameModel,
} from "@livespec/contracts";
import type { WorkerAgent } from "@livespec/model-pools";
import { isLive } from "../domain/session.ts";
import type { SessionRecord } from "../store/index.ts";
import { appendUpdate } from "./activity-log.ts";
import { assemble } from "./assemble.ts";
import type { PoolCore } from "./context.ts";
import { scheduleDelivery } from "./delivery.ts";
import { endSession } from "./ending.ts";
import type { Decided } from "./launch-decisions.ts";
import { decideLaunch } from "./launch-decision.ts";
import { offerFor } from "./launch-offer.ts";
import { isWorkOpen } from "./open-work.ts";
import { isCalledOff, openAgent } from "./opening.ts";
import {
  appendPlaceWarnings,
  discardPlace,
  objectionTo,
  preparePlace,
  warnFolderNotReady,
  warnNoSandbox,
  warnRefusedStart,
  type SessionPlace,
} from "./read-only.ts";
import type { ServeOutcome } from "./scheduler.ts";
import { moveTo } from "./state.ts";
import { tracedCommand } from "./traced.ts";
import { watchSession, workingDirectoryOf } from "./watch.ts";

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

/** One warning per session, however often the launch is retried. */
async function warnLeftOut(
  core: PoolCore,
  rec: SessionRecord,
  leftOut: readonly AgentId[],
): Promise<void> {
  if (leftOut.length === 0 || core.decisions.warnedReadOnly(rec.id)) return;
  core.decisions.markWarnedReadOnly(rec.id);
  await appendUpdate(core, rec, {
    kind: "warning",
    message: `agent ${leftOut.join(", ")} cannot run read-only roles`,
  });
}

/** One warning per session, however often the launch is retried. */
async function warnBlocked(core: PoolCore, rec: SessionRecord, reason: string): Promise<void> {
  if (core.decisions.warnedSandbox(rec.id)) return;
  core.decisions.markWarnedSandbox(rec.id);
  await warnNoSandbox(core, rec, reason);
}

/**
 * Whether the session may still be offered the decided model, free or busy, and the model still
 * offers the decided effort or lists none. Warns once per session about agents left out of the offer.
 */
async function stillOffered(
  core: PoolCore,
  rec: SessionRecord,
  decided: Decided,
): Promise<boolean> {
  const settings = await core.deps.projects.settings(rec.projectId);
  const { free, busy, leftOut } = await offerFor(core, rec, settings);
  await warnLeftOut(core, rec, leftOut);
  if (![...free, ...busy].some((c) => sameModel(c.model, decided.model))) return false;
  const efforts = await core.deps.pools.offeredEfforts(decided.model);
  return efforts.length === 0 || efforts.includes(decided.effort);
}

/**
 * The decision of this launch: kept from an earlier wait while it still holds, else asked and kept.
 * A pin is not kept, so a pinned model that stops being eligible while waited for is noticed.
 */
async function decisionFor(core: PoolCore, rec: SessionRecord): Promise<Decided | undefined> {
  const kept = core.decisions.decision(rec.id);
  if (kept !== undefined) {
    if (await stillOffered(core, rec, kept)) return kept;
    core.decisions.dropDecision(rec.id);
  }
  const { decided, pinned, leftOut, blocked, noModel } = await decideLaunch(core, rec);
  if (blocked !== undefined) await warnBlocked(core, rec, blocked);
  await warnLeftOut(core, rec, leftOut);
  if (blocked !== undefined) core.decisions.markBlocked(rec.id, "no-sandbox");
  if (noModel === true) core.decisions.markBlocked(rec.id, "no-model");
  if (decided !== undefined && pinned !== true) core.decisions.keepDecision(rec.id, decided);
  return decided;
}

/**
 * Everything after the slot is held and the session is `starting`; a failure result ends it as
 * failed. Starts no agent when a stop was requested or the pool was disposed meanwhile.
 */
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
  const place = await preparePlace(core, starting);
  if (isCalledOff(core, starting.id)) return "served";
  if (!place.ok) {
    await warnFolderNotReady(core, starting, place.error.message);
    return { failed: place.error.code };
  }
  if ((await objectionTo(core, starting, place.value)) !== undefined) {
    return { failed: "no-sandbox" };
  }
  await appendPlaceWarnings(core, starting, place.value);
  return createAgent(core, { starting, decided, agent, place: place.value }, origin, progress);
}

type Start = {
  readonly starting: SessionRecord;
  readonly decided: Decided;
  readonly agent: WorkerAgent;
  readonly place: SessionPlace;
};

/** Creates the agent session in its place and brings the stored session to `idle`. */
async function createAgent(
  core: PoolCore,
  { starting, decided, agent, place }: Start,
  origin: string,
  progress: Progress,
): Promise<Outcome> {
  const { deps } = core;
  const assembled = await assemble(
    core,
    { rec: starting, agent, model: decided.model, effort: decided.effort, place },
    origin,
  );
  if (!assembled.ok) return { failed: assembled.error.code };
  const { request, warnings } = assembled.value;
  const cwd = await workingDirectoryOf(core, starting.id, request.cwd);
  const handle = await openAgent(core, starting.id, agent.id, () => deps.port.create(request));
  if (handle === "called-off") return "served";
  if (!handle.ok) {
    await warnRefusedStart(core, starting, handle.error);
    return { failed: "unavailable" };
  }
  progress.agentCreated = true;
  const now = await deps.repo.find(starting.id);
  if (now?.state !== "starting") {
    await deps.port.close(starting.id);
    deps.tokens.revoke(starting.id);
    deps.pools.slots.release(starting.id);
    discardPlace(core, starting);
    return "dropped";
  }
  await deps.repo.setLaunch(starting.id, {
    agentId: agent.id,
    modelId: decided.model.modelId,
    effort: decided.effort,
    agentSessionId: handle.value.agentSessionId,
    decisionId: decided.decisionId,
  });
  const launched = { ...starting, model: decided.model, effort: decided.effort, agentId: agent.id };
  watchSession(core, starting.id, request, cwd);
  for (const message of warnings) {
    await appendUpdate(core, launched, { kind: "warning", message });
  }
  await created(core, launched);
  core.decisions.forget(starting.id);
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
    core.launched.add(rec.id);
    starting = await moveTo(core, rec, "launch");
    if (starting === undefined) {
      deps.pools.slots.release(rec.id);
      return "dropped";
    }
    return await startAgent(core, starting, decided, origin, progress);
  } catch (error) {
    deps.logger.warn("session launch threw", {
      sessionId: rec.id,
      error: errorName(error),
      code: errorCode(error),
    });
    return { failed: "unavailable" };
  }
}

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

/**
 * Serves one waiting launch under the session's chain; waits while there is no origin, model or
 * slot, and closes a session whose work is no longer open. Tells the launch blocked listeners once
 * the chain is left.
 */
export async function serveLaunch(core: PoolCore, s: SessionId): Promise<ServeOutcome> {
  const outcome = await launchOnChain(core, s);
  const blocked = core.decisions.takeBlocked(s);
  if (blocked !== undefined) core.listeners.launchBlocked(s, blocked);
  return outcome;
}

function launchOnChain(core: PoolCore, s: SessionId): Promise<ServeOutcome> {
  return core.serial.run(s, async () => {
    const { deps } = core;
    if (core.flags.disposed) return "dropped";
    const rec = await deps.repo.find(s);
    if (rec?.state !== "pending") return "dropped";
    const origin = deps.origin.get();
    if (origin === undefined) return "waiting";
    if (!(await isWorkOpen(core, s, rec))) {
      await endSession(core, rec, { event: "stop", reason: "closed" });
      return "dropped";
    }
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
