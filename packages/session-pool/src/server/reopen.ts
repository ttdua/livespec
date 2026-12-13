import { domainError, err, ok, type Async, type SessionId } from "@livespec/contracts";
import type { SessionRecord } from "../store/index.ts";
import type { PoolCore } from "./context.ts";
import { launchOrderOf } from "./open.ts";

/** A pending successor of `rec` (next generation, or no generation) that takes over its unread Inputs. */
export async function reopen(
  core: PoolCore,
  rec: SessionRecord,
  generation: number | null,
): Async<SessionRecord, "unavailable"> {
  const { deps } = core;
  try {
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
      createdAt: deps.clock.now(),
    });
    if (stored.added) {
      core.scheduler.requestLaunch(stored.session.id, launchOrderOf(stored.session));
      await deps.delivery.transfer(rec.id, stored.session.id);
    }
    return ok(stored.session);
  } catch (error) {
    deps.logger.warn("session reopen failed", { sessionId: rec.id, error });
    return err(domainError("unavailable", "the successor session could not be stored"));
  }
}

export type { SessionId };
