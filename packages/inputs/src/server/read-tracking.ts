import type { InputId, SessionId, SessionUpdate } from "@livespec/contracts";
import { transact } from "@livespec/store";
import { reposFor, type InputsUnit } from "./deps.ts";
import type { InputDeliveryDeps } from "./input-delivery.ts";
import type { SessionChains } from "./session-chain.ts";

/**
 * Subscribes to `s` and records reads (design D5). The port calls the listener
 * synchronously, even from inside `deliver`, so it only queues work on the
 * session chain: the read runs after any delivery already on the chain, and
 * the listener never awaits, throws or returns a rejected promise.
 */
export function watchReads(
  deps: InputDeliveryDeps,
  chains: SessionChains,
  s: SessionId,
): () => void {
  return deps.port.subscribe(s, (update) => {
    if (!marksRead(update)) return;
    void chains.run([s], () => recordReads(deps, s, update)).catch(() => undefined);
  });
}

type ReadUpdate =
  | Extract<SessionUpdate, { kind: "turn-started" }>
  | Extract<SessionUpdate, { kind: "turn-ended" }>;

const marksRead = (u: SessionUpdate): u is ReadUpdate =>
  u.kind === "turn-started" || (u.kind === "turn-ended" && u.reason === "completed");

async function recordReads(deps: InputDeliveryDeps, s: SessionId, u: ReadUpdate): Promise<void> {
  try {
    await transact(deps.db, deps.clock, async (uow: InputsUnit) => {
      const { inputs } = reposFor(deps.repos, uow);
      const ids: readonly InputId[] =
        u.kind === "turn-started"
          ? u.inputIds
          : (await inputs.listBySession(s, ["delivered"])).map((i) => i.id);
      return inputs.markRead(ids, s, deps.clock.now());
    });
  } catch (error) {
    deps.logger.warn("input read recording failed", { sessionId: s, error });
  }
}
