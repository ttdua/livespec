import {
  domainError,
  err,
  ok,
  type Async,
  type InputId,
  type SessionId,
} from "@livespec/contracts";
import { transact } from "@livespec/store";
import { reposFor, type InputsUnit } from "./deps.ts";
import type { InputDeliveryDeps } from "./input-delivery.ts";
import type { SessionChains } from "./session-chain.ts";
import { traced } from "@livespec/contracts/app";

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
      const moved = await chains.run([from, to], async () => {
        const { value } = await transact(deps.db, deps.clock, (uow: InputsUnit) =>
          reposFor(deps.repos, uow).inputs.transfer(from, to, deps.clock.now()),
        );
        return value;
      });
      span.setAttribute("inputs.count", moved.length);
      return ok(moved);
    },
  );
}
