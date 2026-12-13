import {
  domainError,
  err,
  ok,
  type Async,
  type SessionId,
  type SessionRole,
} from "@livespec/contracts";
import type { LaunchOrder } from "../domain/schedule.ts";
import type { SessionRecord } from "../store/index.ts";
import type { PoolCore } from "./context.ts";
import type { OpenSessionRequest } from "./deps.ts";

export function isWorkerRole(role: SessionRole): role is OpenSessionRequest["role"] {
  return role !== "orchestrator";
}

/** Launch order of a pending session: the pool does not know the change's priority. */
export function launchOrderOf(rec: SessionRecord): LaunchOrder {
  return rec.subject.kind === "shaping"
    ? { subject: "shaping" }
    : { subject: "change", priority: "normal", startedAt: rec.createdAt, changeId: rec.subject.id };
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
    const stored = await deps.repo.insert({
      id: deps.ids.next("session"),
      projectId: r.projectId,
      subject: r.subject,
      role: r.role,
      generation: r.generation ?? null,
      taskId: r.taskId,
      cwd: r.cwd,
      work: r.work,
      phaseKind: r.phaseKind ?? null,
      createdAt: deps.clock.now(),
    });
    if (stored.added) {
      core.intents.set(stored.session.id, {
        ...(r.userModel === undefined ? {} : { userModel: r.userModel }),
        ...(r.userEffort === undefined ? {} : { userEffort: r.userEffort }),
        ...(r.pack === undefined ? {} : { pack: r.pack }),
      });
      core.scheduler.requestLaunch(stored.session.id, launchOrderOf(stored.session));
      core.kick();
    }
    return ok(stored.session.id);
  } catch (error) {
    deps.logger.warn("session open failed", { error });
    return err(domainError("store-failed", "the session could not be stored"));
  }
}
