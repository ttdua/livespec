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
import { subjectState } from "./subject-state.ts";
import type { PoolCore } from "./context.ts";
import type { OpenSessionRequest } from "./deps.ts";

export function isWorkerRole(role: SessionRole): role is OpenSessionRequest["role"] {
  return role !== "orchestrator";
}

export async function openSession(
  core: PoolCore,
  r: OpenSessionRequest,
): Async<SessionId, "invalid-role" | "store-failed"> {
  const { deps } = core;
  if (!isWorkerRole(r.role)) {
    return err(domainError("invalid-role", "orchestrator sessions are not pool sessions"));
  }
  try {
    const inherited = await subjectState(deps.repo, r.subject);
    const stored = await deps.repo.insert({
      id: r.id ?? deps.ids.next("session"),
      projectId: r.projectId,
      subject: r.subject,
      role: r.role,
      generation: r.generation ?? null,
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
    if (stored.added) {
      await core.events.stateChanged(stored.session, stored.session.state);
      core.scheduler.requestLaunch(stored.session.id);
      core.kick();
    }
    return ok(stored.session.id);
  } catch (error) {
    deps.logger.warn("session open failed", { error: errorName(error) });
    return err(domainError("store-failed", "the session could not be stored"));
  }
}
