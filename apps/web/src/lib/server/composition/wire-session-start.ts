import type { ChangesService } from "@livespec/changes";
import type { Logger } from "@livespec/contracts";
import { singleton, token, type Registry, type Resolver } from "@livespec/di";
import { errorName } from "@livespec/session-pool";
import { ChangesToken, LoggerToken, SessionPoolToken, ShapingSessionsToken } from "./tokens.ts";
import { startShapingSessions } from "./wire-shaping-sessions.ts";

type SessionStart = {
  /** Resolves when the step has finished, or was disposed before it began; never rejects. */
  readonly done: Promise<void>;
};

/** The app-start step that continues the main and Shaping sessions after the pool's recovery. */
export const SessionStartToken = token<SessionStart>("SessionStart");

type DisposableSessionStart = SessionStart & {
  /** Cancels a step that has not begun and waits for a running one. */
  dispose(): Promise<void>;
};

/** Continues the main sessions and the Shaping sessions side by side; a failure is logged. */
async function continueSessions(
  r: Resolver,
  changes: Pick<ChangesService, "continueMainSessions">,
  logger: Logger,
): Promise<void> {
  const passes = [changes.continueMainSessions(), startShapingSessions(r)];
  for (const pass of await Promise.allSettled(passes)) {
    if (pass.status === "rejected") {
      logger.error("session start step failed", { error: errorName(pass.reason) });
    }
  }
}

/** Runs `step` once `ready` has resolved, unless it is disposed first. */
function startWhen(ready: Promise<void>, step: () => Promise<void>): DisposableSessionStart {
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
  const steps = new WeakMap<SessionStart, DisposableSessionStart>();
  return registry.bind(
    SessionStartToken,
    singleton<SessionStart>(
      (r) => {
        const changes = r.resolve(ChangesToken);
        const logger = r.resolve(LoggerToken);
        r.resolve(ShapingSessionsToken);
        const step = startWhen(r.resolve(SessionPoolToken).recovered(), () =>
          continueSessions(r, changes, logger),
        );
        steps.set(step, step);
        return step;
      },
      { dispose: (step) => steps.get(step)?.dispose() },
    ),
  );
}
