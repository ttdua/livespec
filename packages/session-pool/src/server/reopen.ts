import { errorName } from "../error-name.ts";
import { domainError, err, ok, type Async } from "@livespec/contracts";
import type { SessionRecord } from "../store/index.ts";
import { subjectState } from "./subject-state.ts";
import type { PoolCore } from "./context.ts";

/** A pending successor of `rec` (next generation, or no generation) that takes over its unread Inputs. */
export async function reopen(
  core: PoolCore,
  rec: SessionRecord,
  generation: number | null,
): Async<SessionRecord, "unavailable"> {
  const { deps } = core;
  try {
    const current = await subjectState(deps.repo, rec.subject);
    const stored = await deps.repo.insert({
      id: deps.ids.next("session"),
      projectId: rec.projectId,
      subject: rec.subject,
      role: rec.role,
      generation,
      taskId: rec.taskId,
      cwd: rec.cwd,
      work: rec.work,
      phaseKind: rec.phaseKind,
      pack: rec.pack,
      unitId: rec.unitId,
      attempt: rec.attempt,
      triedModels: rec.triedModels,
      pin: rec.pin,
      ...(rec.brief === undefined ? {} : { brief: rec.brief }),
      priority: current.priority,
      paused: current.paused,
      createdAt: deps.clock.now(),
    });
    if (stored.added) {
      await core.events.stateChanged(stored.session, stored.session.state);
      core.scheduler.requestLaunch(stored.session.id);
      await deps.delivery.transfer(rec.id, stored.session.id);
    }
    return ok(stored.session);
  } catch (error) {
    deps.logger.warn("session reopen failed", { sessionId: rec.id, error: errorName(error) });
    return err(domainError("unavailable", "the successor session could not be stored"));
  }
}
