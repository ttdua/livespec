import {
  domainError,
  err,
  ok,
  type DomainError,
  type DomainEvent,
  type InputId,
  type Result,
  type SessionId,
} from "@livespec/contracts";
import { publishAfterCommit, traced } from "@livespec/contracts/app";
import { transact } from "@livespec/store";
import type { InputRef } from "../domain/values.ts";
import { reposFor, type InputsUnit } from "./deps.ts";
import type { InputDeliveryDeps } from "./input-delivery.ts";
import type { SessionChains } from "./session-chain.ts";
import { inputStateChanged } from "./input-events.ts";

/**
 * Sets the `delivered` unread Inputs of `s` back to `queued` in one transaction, on the
 * session chain so it never interleaves with its deliveries or transfers; publishes after commit.
 */
export function requeueDelivered(
  deps: InputDeliveryDeps,
  chains: SessionChains,
  s: SessionId,
): Promise<Result<readonly InputId[], DomainError<"store-failed">>> {
  return traced(deps.tracer, "inputs.requeue", { "session.id": s }, async (span) => {
    let events: readonly DomainEvent[] = [];
    try {
      const moved = await chains.run([s], async () => {
        const done = await requeueUnread(deps, s);
        events = done.events;
        return done.moved;
      });
      span.setAttribute("inputs.count", moved.length);
      return ok(moved.map((r) => r.id));
    } catch (error) {
      deps.logger.warn("input requeue store call failed", { sessionId: s, error });
      return err(domainError("store-failed", `input requeue failed for ${s}`, { sessionId: s }));
    } finally {
      // Outside the session chain, so a handler may use this session again (design D5).
      await publishAfterCommit(deps.bus, events, deps.logger);
    }
  });
}

async function requeueUnread(
  deps: InputDeliveryDeps,
  s: SessionId,
): Promise<{ moved: readonly InputRef[]; events: readonly DomainEvent[] }> {
  const { value, events } = await transact(deps.db, deps.clock, async (uow: InputsUnit) => {
    const moved = await reposFor(deps.repos, uow).inputs.requeue(s, deps.clock.now());
    for (const ref of moved) uow.recordEvent(inputStateChanged(deps, ref, s, "requeued"));
    return moved;
  });
  return { moved: value, events };
}
