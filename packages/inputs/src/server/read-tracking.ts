import type { DomainEvent, InputId, SessionId, SessionUpdate } from "@livespec/contracts";
import { publishAfterCommit } from "@livespec/contracts/app";
import { transact } from "@livespec/store";
import { reposFor, type InputsUnit } from "./deps.ts";
import { inputStateChanged } from "./input-events.ts";
import type { InputDeliveryDeps, PendingPublishes } from "./input-delivery.ts";
import type { SessionChains } from "./session-chain.ts";

/**
 * Subscribes to `s` and records reads (design D5). The port calls the listener
 * synchronously, even from inside `deliver`, so it only queues work on the
 * session chain: the read runs after any delivery already on the chain, its
 * events are published after commit outside the chain, and the listener never
 * awaits, throws or returns a rejected promise.
 */
export function watchReads(
  deps: InputDeliveryDeps,
  chains: SessionChains,
  pending: PendingPublishes,
  s: SessionId,
): () => void {
  return deps.port.subscribe(s, (update) => {
    if (!marksRead(update)) return;
    pending.track(
      s,
      chains
        .run([s], () => recordReads(deps, s, update))
        .then((events) => publishAfterCommit(deps.bus, events, deps.logger))
        .catch((error: unknown) => {
          deps.logger.warn("input read update failed", {
            sessionId: s,
            error: error instanceof Error ? error.name : "unknown",
          });
        }),
    );
  });
}

type ReadUpdate =
  Extract<SessionUpdate, { kind: "turn-started" }> | Extract<SessionUpdate, { kind: "turn-ended" }>;

const marksRead = (u: SessionUpdate): u is ReadUpdate =>
  u.kind === "turn-started" || (u.kind === "turn-ended" && u.reason === "completed");

async function recordReads(
  deps: InputDeliveryDeps,
  s: SessionId,
  u: ReadUpdate,
): Promise<readonly DomainEvent[]> {
  try {
    const { events } = await transact(deps.db, deps.clock, async (uow: InputsUnit) => {
      const { inputs } = reposFor(deps.repos, uow);
      const ids: readonly InputId[] =
        u.kind === "turn-started"
          ? u.inputIds
          : (await inputs.listBySession(s, ["delivered"])).map((i) => i.id);
      const marked = await inputs.markRead(ids, s, deps.clock.now());
      for (const ref of marked) uow.recordEvent(inputStateChanged(deps, ref, s, "read"));
    });
    return events;
  } catch (error) {
    deps.logger.warn("input read recording failed", { sessionId: s, error });
    return [];
  }
}
