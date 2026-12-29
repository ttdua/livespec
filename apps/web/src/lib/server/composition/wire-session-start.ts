import type { ChangesService } from "@livespec/changes";
import type { Logger } from "@livespec/contracts";
import { singleton, token, type Registry } from "@livespec/di";
import { errorName } from "@livespec/session-pool";
import { ChangesToken, LoggerToken, SessionPoolToken } from "./tokens.ts";
import { shapingSessionsStartOf } from "./wire-shaping-sessions.ts";

type SessionStart = {
  /** Resolves when the step has finished, or was disposed before it began; never rejects. */
  readonly done: Promise<void>;
  /** Cancels a step that has not begun and waits for a running one. */
  dispose(): Promise<void>;
};

/** The app-start step that continues the main and Shaping sessions after the pool's recovery. */
export const SessionStartToken = token<SessionStart>("SessionStart");

/** Continues the main sessions and the Shaping sessions side by side; a failure is logged. */
async function continueSessions(
  changes: Pick<ChangesService, "continueMainSessions">,
  startShapings: () => Promise<void>,
  logger: Logger,
): Promise<void> {
  const passes = [changes.continueMainSessions(), startShapings()];
  for (const pass of await Promise.allSettled(passes)) {
    if (pass.status === "rejected") {
      logger.error("session start step failed", { error: errorName(pass.reason) });
    }
  }
}

/** Runs `step` once `ready` has resolved, unless it is disposed first. */
function startWhen(ready: Promise<void>, step: () => Promise<void>): SessionStart {
  const disposal = Promise.withResolvers<void>();
  let disposed = false;
  const run = async (): Promise<void> => {
    await Promise.race([ready, disposal.promise]);
    if (!disposed) await step();
  };
  const done = run();
  return {
    done,
    dispose() {
      disposed = true;
      disposal.resolve();
      return done;
    },
  };
}

/**
 * Binds the start step. Resolving it starts waiting for the pool's recovery; it resolves the
 * services it uses first, so it is disposed before them.
 */
export function bindSessionStart(registry: Registry): Registry {
  return registry.bind(
    SessionStartToken,
    singleton<SessionStart>(
      (r) => {
        const changes = r.resolve(ChangesToken);
        const logger = r.resolve(LoggerToken);
        const startShapings = shapingSessionsStartOf(r);
        return startWhen(r.resolve(SessionPoolToken).recovered(), () =>
          continueSessions(changes, startShapings, logger),
        );
      },
      { dispose: (step) => step.dispose() },
    ),
  );
}
