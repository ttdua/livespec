import type { Logger, SessionId } from "@livespec/contracts";
import { errorName } from "../error-name.ts";
import type { LaunchBlockReason } from "./deps.ts";

type TurnEnded = (s: SessionId) => void;
type LaunchBlocked = (s: SessionId, reason: LaunchBlockReason) => void;

/**
 * The subscribers of the pool's signals. A listener that throws or rejects is logged; a rejecting
 * one is not waited for. Call the notifiers outside the session's serial chain.
 */
export type PoolListeners = {
  onTurnEnded(f: TurnEnded): () => void;
  onLaunchBlocked(f: LaunchBlocked): () => void;
  turnEnded: TurnEnded;
  launchBlocked: LaunchBlocked;
};

export function createPoolListeners(logger: Logger): PoolListeners {
  const turnEnds = new Set<TurnEnded>();
  const launchBlocks = new Set<LaunchBlocked>();

  const subscribe = <F>(listeners: Set<F>, f: F): (() => void) => {
    listeners.add(f);
    return () => void listeners.delete(f);
  };

  const notify = <F>(listeners: Set<F>, s: SessionId, call: (f: F) => unknown): void => {
    const failed = (error: unknown): void => {
      logger.warn("pool listener failed", { sessionId: s, error: errorName(error) });
    };
    for (const f of listeners) {
      try {
        void Promise.resolve(call(f)).catch(failed);
      } catch (error) {
        failed(error);
      }
    }
  };

  return {
    onTurnEnded: (f) => subscribe(turnEnds, f),
    onLaunchBlocked: (f) => subscribe(launchBlocks, f),
    turnEnded: (s) => notify(turnEnds, s, (f) => f(s)),
    launchBlocked: (s, reason) => notify(launchBlocks, s, (f) => f(s, reason)),
  };
}
