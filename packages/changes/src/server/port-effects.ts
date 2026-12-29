import { err, type DomainError, type Result, type SessionId } from "@livespec/contracts";
import type { Change } from "../domain/change.ts";
import type { ChangesServiceDeps } from "./deps.ts";

/** A port call that may reject: a throw becomes the failure `thrown`, so it stays post-commit. */
export async function attempt<T>(
  call: () => Promise<Result<T, DomainError<string>>>,
  thrown: string,
): Promise<Result<T, { code: string }>> {
  try {
    const result = await call();
    return result.ok ? result : err({ code: result.error.code });
  } catch {
    return err({ code: thrown });
  }
}

/** Logs a failed port call with ids and the code only, never the context package text. */
export function logPortFailure(
  deps: ChangesServiceDeps,
  call: string,
  change: Change,
  code: string,
): void {
  deps.logger.warn("changes port call failed", {
    call,
    code,
    changeId: change.id,
    projectId: change.projectId,
  });
}

/** The session that holds the change's main role; a failed read is logged and answers none. */
export async function currentSessionOf(
  deps: ChangesServiceDeps,
  change: Change,
): Promise<SessionId | undefined> {
  try {
    return await deps.sessions.current(change.id);
  } catch {
    logPortFailure(deps, "MainSessions.current", change, "current-threw");
    return undefined;
  }
}

/** Closes the main sessions of a change that was started before it closed; failures are logged. */
export async function closeMainSession(deps: ChangesServiceDeps, before: Change): Promise<void> {
  if (before.state.stage !== "started") return;
  try {
    await deps.sessions.close(before.id);
  } catch {
    logPortFailure(deps, "MainSessions.close", before, "close-failed");
  }
}
