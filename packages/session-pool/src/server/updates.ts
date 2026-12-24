import { errorName } from "../error-name.ts";
import type { SessionUpdate, TokenUsage, UsageRecord } from "@livespec/contracts";
import { warmUntilOf } from "../domain/schedule.ts";
import { isLive } from "../domain/session.ts";
import type { SessionRecord } from "../store/index.ts";
import { appendUpdate } from "./activity-log.ts";
import type { PoolCore } from "./context.ts";
import { scheduleDelivery } from "./delivery.ts";
import { onStepBoundary } from "./effort-batch.ts";
import { endSession } from "./ending.ts";
import { moveTo } from "./state.ts";
import { recordTurn } from "./turn-log.ts";

async function tierOf(core: PoolCore, rec: SessionRecord) {
  if (rec.agentId === null) return undefined;
  const models = await core.deps.pools.listModels(rec.agentId);
  return models.find((m) => m.ref.modelId === rec.model?.modelId)?.tier;
}

async function recordUsage(
  core: PoolCore,
  rec: SessionRecord,
  usage: TokenUsage,
  durationMs: number,
): Promise<void> {
  const { deps } = core;
  const tier = await tierOf(core, rec);
  const record: UsageRecord = {
    id: deps.ids.next("usage-record"),
    at: deps.clock.now(),
    projectId: rec.projectId,
    ...(rec.subject.kind === "change"
      ? { changeId: rec.subject.id }
      : { shapingId: rec.subject.id }),
    ...(rec.unitId === null ? {} : { unitId: rec.unitId }),
    sessionId: rec.id,
    role: rec.role,
    ...(rec.phaseKind === null ? {} : { phaseKind: rec.phaseKind }),
    ...(rec.agentId === null ? {} : { agentId: rec.agentId }),
    modelId: rec.model?.modelId ?? "unknown",
    ...(tier === undefined ? {} : { tier }),
    ...(rec.effort === null ? {} : { effort: rec.effort }),
    tokens: usage,
    durationMs,
  };
  const stored = await deps.usage.record(record);
  if (!stored.ok) deps.logger.warn("usage not recorded", { sessionId: rec.id });
}

async function measureCacheLoss(core: PoolCore, rec: SessionRecord, usage: TokenUsage) {
  const live = core.live.get(rec.id);
  if (live === undefined) return;
  const lost = live.effortChanged && usage.cacheRead === 0 && (live.lastCacheRead ?? 0) > 0;
  if (lost && rec.model !== null) await core.deps.pools.reportCacheLoss(rec.model);
  live.effortChanged = false;
  live.lastCacheRead = usage.cacheRead;
}

/** Whether the turn end was applied; `false` when the state machine refused it. */
async function onTurnEnded(
  core: PoolCore,
  rec: SessionRecord,
  usage: TokenUsage,
  onStored: () => void,
): Promise<boolean> {
  const { deps } = core;
  const live = core.live.get(rec.id);
  const now = deps.clock.now();
  const started = live?.turnStartedAt;
  const moved = await moveTo(core, rec, "turn-end", { warmUntil: warmUntilOf(now) });
  deps.pools.slots.release(rec.id);
  if (moved === undefined) return false;
  onStored();
  await recordUsage(
    core,
    rec,
    usage,
    started === undefined ? 0 : now.getTime() - started.getTime(),
  );
  await measureCacheLoss(core, rec, usage);
  if (live !== undefined) live.turnStartedAt = undefined;
  void scheduleDelivery(core, rec.id);
  core.kick();
  return true;
}

async function apply(
  core: PoolCore,
  rec: SessionRecord,
  u: SessionUpdate,
  turnStored: () => void,
): Promise<void> {
  await recordTurn(core, rec.id, u);
  const live = core.live.get(rec.id);
  switch (u.kind) {
    case "turn-started":
      if (live !== undefined) {
        live.turn += 1;
        live.openMessage = undefined;
        live.turnStartedAt = core.deps.clock.now();
      }
      await moveTo(core, rec, "turn-start");
      return;
    case "turn-ended":
      if (await onTurnEnded(core, rec, u.usage, turnStored)) {
        await onStepBoundary(core, rec.id, true);
      }
      return;
    case "exited":
      if (live?.closing === true) return;
      await endSession(core, rec, { event: "agent-exited", reason: "exited" });
      return;
    case "tool-call":
      await appendUpdate(core, rec, u);
      if (u.status !== "started") await onStepBoundary(core, rec.id);
      return;
    case "message":
    case "warning":
    case "permission":
      await appendUpdate(core, rec, u);
  }
}

/**
 * The listener of one watched session: each update runs on the session's chain against its stored
 * state. The turn end listeners are told once the chain is left.
 */
export function updateListener(core: PoolCore, id: SessionRecord["id"]) {
  return (u: SessionUpdate): void => {
    const live = core.live.get(id);
    if (u.kind === "turn-ended" && live !== undefined) live.turnEnds += 1;
    let turnEnded = false;
    void core.serial
      .run(id, async () => {
        if (core.flags.disposed) return;
        const rec = await core.deps.repo.find(id);
        if (rec === undefined || !isLive(rec.state)) return;
        await apply(core, rec, u, () => {
          turnEnded = true;
        });
      })
      .catch((error: unknown) => {
        core.deps.logger.warn("session update failed", { sessionId: id, error: errorName(error) });
      })
      .finally(() => {
        if (turnEnded) core.listeners.turnEnded(id);
      });
  };
}
