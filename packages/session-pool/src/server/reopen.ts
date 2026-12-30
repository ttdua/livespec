import { errorName } from "../error-name.ts";
import { domainError, err, ok, type Async } from "@livespec/contracts";
import type { SessionRecord } from "../store/index.ts";
import type { PoolCore } from "./context.ts";
import { gatherUnread } from "./gather.ts";
import { nextGeneration } from "./role-holders.ts";
import { subjectState } from "./subject-state.ts";

/**
 * Stores a pending successor of `rec` in the same role, waiting after an interrupt when `holdAfter`
 * is set. `added` is false when another call stored that generation first.
 */
export async function storeSuccessor(
  core: PoolCore,
  rec: SessionRecord,
  holdAfter: number | null,
): Async<{ readonly session: SessionRecord; readonly added: boolean }, "unavailable"> {
  const { deps } = core;
  try {
    const current = await subjectState(deps.repo, rec.subject);
    const stored = await deps.repo.insert({
      id: deps.ids.next("session"),
      projectId: rec.projectId,
      subject: rec.subject,
      role: rec.role,
      roleKey: rec.roleKey,
      generation: await nextGeneration(deps.repo, rec),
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
      holdAfter,
    });
    if (stored.added) await core.events.stateChanged(stored.session, stored.session.state);
    return ok(stored);
  } catch (error) {
    deps.logger.warn("session reopen failed", { sessionId: rec.id, error: errorName(error) });
    return err(domainError("unavailable", "the successor session could not be stored"));
  }
}

/**
 * Gives a session without an agent a pending successor that takes over its unread Inputs; the
 * session itself is left as stored. Never rejects; a successor that cannot be stored is logged.
 */
export async function reopen(core: PoolCore, rec: SessionRecord): Promise<void> {
  const stored = await storeSuccessor(core, rec, null);
  if (!stored.ok || !stored.value.added) return;
  const { id } = stored.value.session;
  await gatherUnread(core, id);
  core.scheduler.requestLaunch(id);
}
