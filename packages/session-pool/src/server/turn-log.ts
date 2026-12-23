import type { SessionId, SessionUpdate } from "@livespec/contracts";
import { scrubText } from "@livespec/telemetry";
import { advanceTurn, startTurn } from "../domain/turn.ts";
import { errorName } from "../error-name.ts";
import type { PoolCore } from "./context.ts";
import type { LiveSession } from "./live-sessions.ts";

async function openNext(core: PoolCore, id: SessionId, live: LiveSession): Promise<void> {
  const last = live.openTurn?.record.seq ?? (await core.deps.repo.lastTurn(id))?.seq ?? 0;
  live.openTurn = startTurn(last + 1, core.deps.clock.now());
  await core.deps.repo.saveTurn(id, live.openTurn.record);
}

async function advanceOpen(
  core: PoolCore,
  id: SessionId,
  live: LiveSession,
  u: SessionUpdate,
): Promise<void> {
  const turn = live.openTurn;
  if (turn === undefined) return;
  const secrets = [...live.secrets, ...core.deps.knownSecrets()];
  const next = advanceTurn(turn, u, {
    at: core.deps.clock.now(),
    filter: { secrets, scrub: scrubText },
  });
  live.openTurn = next;
  if (next.record !== turn.record) await core.deps.repo.saveTurn(id, next.record);
}

function warnNotRecorded(core: PoolCore, id: SessionId, error: unknown): void {
  core.deps.logger.warn("turn not recorded", { sessionId: id, error: errorName(error) });
}

/**
 * Stores what an update changes of the session's turn. Never rejects: a failure is logged and the
 * next change stores the whole turn again, except that a turn whose number could not be read is
 * not recorded at all. Call only under the session's serial chain.
 */
export async function recordTurn(core: PoolCore, id: SessionId, u: SessionUpdate): Promise<void> {
  const live = core.live.get(id);
  if (live === undefined) return;
  try {
    if (u.kind === "turn-started") await openNext(core, id, live);
    else await advanceOpen(core, id, live, u);
  } catch (error) {
    warnNotRecorded(core, id, error);
  }
}

/**
 * Makes the turns an earlier run left running `interrupted`. Never rejects. Call only under the
 * session's serial chain, before the session is watched.
 */
export async function interruptLeftTurns(core: PoolCore, id: SessionId): Promise<void> {
  try {
    await core.deps.repo.interruptRunningTurns(id);
  } catch (error) {
    warnNotRecorded(core, id, error);
  }
}
