import { domainError, err, ok, type Async, type SessionId } from "@livespec/contracts";
import { isLive, isOver } from "../domain/session.ts";
import { errorCode, errorName } from "../error-name.ts";
import type { SessionRecord } from "../store/index.ts";
import type { PoolCore } from "./context.ts";
import { isCalledOff } from "./opening.ts";
import { isBusy } from "./quiet.ts";
import { failBroken, resumeOne } from "./recovery.ts";
import { moveTo } from "./state.ts";

const notFound = (s: SessionId) => err(domainError("session-not-found", `no session ${s}`));
const unavailable = (message: string) => err(domainError("unavailable", message));

/** Stops watching first, so the exit of the closed agent session does not fail the session. */
async function endAgent(core: PoolCore, rec: SessionRecord): Promise<void> {
  const { deps } = core;
  core.live.untrack(rec.id);
  core.scheduler.cancel(rec.id);
  const closed = await deps.port.close(rec.id);
  if (!closed.ok && closed.error.code !== "not-found") {
    deps.logger.warn("agent session close failed", { sessionId: rec.id });
  }
  deps.tokens.revoke(rec.id);
  deps.pools.slots.release(rec.id);
}

/** `SessionPool.rest`. */
export function restSession(
  core: PoolCore,
  s: SessionId,
): Async<void, "session-not-found" | "session-busy"> {
  return core.serial.run(s, async () => {
    const rec = await core.deps.repo.find(s);
    if (rec === undefined) return notFound(s);
    if (isOver(rec.state) || rec.state === "resting") return ok(undefined);
    if (await isBusy(core, rec)) {
      return err(domainError("session-busy", `session ${s} is not idle`));
    }
    try {
      await endAgent(core, rec);
      await moveTo(core, rec, "rest");
    } catch (error) {
      await failBroken(core, s, isLive);
      throw error;
    }
    core.kick();
    return ok(undefined);
  });
}

/** Leaves the session as stored, for the stop that was requested; ends the agent already resumed. */
async function abandonResume(core: PoolCore, rec: SessionRecord): Promise<void> {
  try {
    await endAgent(core, rec);
  } catch (error) {
    core.deps.logger.warn("agent session close failed", {
      sessionId: rec.id,
      error: errorName(error),
    });
  }
}

async function resumeResting(
  core: PoolCore,
  rec: SessionRecord,
  origin: string,
): Async<void, "unavailable"> {
  try {
    const outcome = await resumeOne(core, rec, origin);
    if (outcome === "resumed") return ok(undefined);
  } catch (error) {
    core.deps.logger.warn("session reattach threw", {
      sessionId: rec.id,
      error: errorName(error),
      code: errorCode(error),
    });
    if (isCalledOff(core, rec.id)) await abandonResume(core, rec);
    else await failBroken(core, rec.id, (state) => !isOver(state));
  }
  return unavailable("the agent session could not be resumed");
}

/** `SessionPool.reattach`. */
export function reattachSession(
  core: PoolCore,
  s: SessionId,
): Async<void, "session-not-found" | "unavailable"> {
  return core.serial.run(s, async () => {
    const rec = await core.deps.repo.find(s);
    if (rec === undefined) return notFound(s);
    if (isOver(rec.state)) return unavailable(`session ${s} has ended`);
    if (rec.state !== "resting") return ok(undefined);
    const origin = core.deps.origin.get();
    if (origin === undefined) return unavailable("the daemon origin is not set");
    return resumeResting(core, rec, origin);
  });
}
