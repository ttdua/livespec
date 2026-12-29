import { errorName } from "../error-name.ts";
import {
  domainError,
  err,
  ok,
  type Async,
  type SessionId,
  type SessionRole,
} from "@livespec/contracts";
import { boundWorkBrief } from "@livespec/decider";
import { isNumberedRole } from "../domain/role.ts";
import type { PoolCore } from "./context.ts";
import type { OpenSessionRequest } from "./deps.ts";
import { isWorkOpen } from "./open-work.ts";
import { takeOver } from "./replace.ts";
import { createRoleHolders } from "./role-holders.ts";
import { subjectState } from "./subject-state.ts";

export function isWorkerRole(role: SessionRole): role is OpenSessionRequest["role"] {
  return role !== "orchestrator";
}

/** The role key a new session gets from the one it follows; `undefined` gives it its own. */
async function inheritedKey(core: PoolCore, r: OpenSessionRequest): Promise<string | undefined> {
  if (r.follows === undefined || isNumberedRole(r.role)) return undefined;
  return (await core.deps.repo.find(r.follows))?.roleKey;
}

/** What an opening of the same session gave before: the holder of a numbered role, or the given id. */
async function openedBefore(core: PoolCore, r: OpenSessionRequest): Promise<SessionId | undefined> {
  const { repo } = core.deps;
  if (isNumberedRole(r.role)) return (await createRoleHolders(repo).ofSubject(r.subject))?.id;
  return r.id === undefined ? undefined : (await repo.find(r.id))?.id;
}

/** `SessionPool.open`. */
export async function openSession(
  core: PoolCore,
  r: OpenSessionRequest,
): Async<SessionId, "invalid-role" | "store-failed" | "work-closed"> {
  const { deps } = core;
  if (!isWorkerRole(r.role)) {
    return err(domainError("invalid-role", "orchestrator sessions are not pool sessions"));
  }
  try {
    const before = await openedBefore(core, r);
    if (before !== undefined) return ok(before);
    const id = r.id ?? deps.ids.next("session");
    if (!(await isWorkOpen(core, id, r))) {
      return err(domainError("work-closed", "the work of the session is not open"));
    }
    const roleKey = await inheritedKey(core, r);
    const inherited = await subjectState(deps.repo, r.subject);
    const stored = await deps.repo.insert({
      id,
      projectId: r.projectId,
      subject: r.subject,
      role: r.role,
      generation: isNumberedRole(r.role) ? 1 : null,
      ...(roleKey === undefined ? {} : { roleKey }),
      taskId: r.taskId,
      cwd: r.cwd,
      work: r.work,
      phaseKind: r.phaseKind ?? null,
      pack: r.pack ?? null,
      unitId: r.unitId ?? null,
      attempt: r.attempt ?? 1,
      triedModels: r.triedModels ?? [],
      pin: r.pin ?? null,
      ...(r.brief === undefined ? {} : { brief: boundWorkBrief(r.brief) }),
      priority: r.priority ?? inherited.priority,
      paused: inherited.paused,
      createdAt: deps.clock.now(),
    });
    if (!stored.added) {
      return ok((await openedBefore(core, r)) ?? stored.session.id);
    }
    await core.events.stateChanged(stored.session, stored.session.state);
    await takeOver(core, stored.session);
    core.scheduler.requestLaunch(stored.session.id);
    core.kick();
    return ok(stored.session.id);
  } catch (error) {
    deps.logger.warn("session open failed", { error: errorName(error) });
    return err(domainError("store-failed", "the session could not be stored"));
  }
}
