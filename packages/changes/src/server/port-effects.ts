import { err, type DomainError, type Result, type SessionId } from "@livespec/contracts";
import type { Change } from "../domain/change.ts";
import type { ChangesServiceDeps } from "./deps.ts";

export const mainSessionOf = (change: Change): SessionId | undefined =>
  change.state.stage === "started" ? change.state.mainSession : undefined;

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

/** Closes the main session a change had before it closed; failures are logged. */
export async function closeMainSession(deps: ChangesServiceDeps, before: Change): Promise<void> {
  const session = mainSessionOf(before);
  if (session === undefined) return;
  try {
    await deps.sessions.close(session);
  } catch {
    logPortFailure(deps, "MainSessions.close", before, "close-failed");
  }
}
