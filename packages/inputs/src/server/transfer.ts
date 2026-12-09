import {
  domainError,
  err,
  ok,
  type Async,
  type DomainEvent,
  type InputId,
  type SessionId,
} from "@livespec/contracts";
import type { InputRef } from "../domain/values.ts";
import { transact } from "@livespec/store";
import { reposFor, type InputsUnit } from "./deps.ts";
import type { InputDeliveryDeps } from "./input-delivery.ts";
import type { SessionChains } from "./session-chain.ts";
import { publishAfterCommit, traced } from "@livespec/contracts/app";
import { inputStateChanged } from "./input-events.ts";

/**
 * Moves the `queued`/`delivered` Inputs of `from` to `to` in one transaction (design D6),
 * on the chains of both sessions so it never interleaves with their deliveries or reads.
 */
export function transferUnread(
  deps: InputDeliveryDeps,
  chains: SessionChains,
  from: SessionId,
  to: SessionId,
): Async<readonly InputId[], "same-session"> {
  return traced(
    deps.tracer,
    "inputs.transfer",
    { "session.id": from, "session.to": to },
    async (span) => {
      if (from === to) {
        return err(domainError("same-session", `cannot transfer ${from} onto itself`));
      }
      const { moved, events } = await chains.run([from, to], () => moveUnread(deps, from, to));
      // Outside the session chains, so a handler may use these sessions again (design D5).
      await publishAfterCommit(deps.bus, events, deps.logger);
      span.setAttribute("inputs.count", moved.length);
      return ok(moved.map((r) => r.id));
    },
  );
}

async function moveUnread(
  deps: InputDeliveryDeps,
  from: SessionId,
  to: SessionId,
): Promise<{ moved: readonly InputRef[]; events: readonly DomainEvent[] }> {
  const { value, events } = await transact(deps.db, deps.clock, async (uow: InputsUnit) => {
    const moved = await reposFor(deps.repos, uow).inputs.transfer(from, to, deps.clock.now());
    for (const ref of moved) uow.recordEvent(inputStateChanged(deps, ref, to, "transferred"));
    return moved;
  });
  return { moved: value, events };
}
