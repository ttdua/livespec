import {
  domainError,
  err,
  ok,
  type Async,
  type DomainEvent,
  type InputId,
  type SessionId,
} from "@livespec/contracts";
import { publishAfterCommit, traced } from "@livespec/contracts/app";
import { transact } from "@livespec/store";
import type { Kysely } from "kysely";
import type { Input, InputRef } from "../domain/values.ts";
import type { InputsDb } from "../store/index.ts";
import { reposFor, type InputsUnit } from "./deps.ts";
import type { InputDeliveryDeps } from "./input-delivery.ts";
import type { SessionChains } from "./session-chain.ts";
import { inputStateChanged } from "./input-events.ts";

export type TransferOptions = Readonly<{
  /** Answers `true` for an unread Input that stays with the old session, as it is. */
  keep?: (input: Input) => boolean;
  /**
   * A write stored with the move, in its transaction and before any event is published; `moved`
   * holds the ids of the moved Inputs and may be empty. A throw moves nothing and rejects the
   * transfer. It must use `trx` only: anything else waits for the open transaction.
   */
  inUnit?: (trx: Kysely<InputsDb>, moved: readonly InputId[]) => Promise<void>;
}>;

/**
 * Moves the `queued`/`delivered` Inputs of `from` to `to` in one transaction (design D6),
 * on the chains of both sessions so it never interleaves with their deliveries or reads.
 * `opts` leaves Inputs behind or carries a write into that transaction.
 */
export function transferUnread(
  deps: InputDeliveryDeps,
  chains: SessionChains,
  from: SessionId,
  to: SessionId,
  opts: TransferOptions = {},
): Async<readonly InputId[], "same-session"> {
  return traced(
    deps.tracer,
    "inputs.transfer",
    { "session.id": from, "session.to": to },
    async (span) => {
      if (from === to) {
        return err(domainError("same-session", `cannot transfer ${from} onto itself`));
      }
      const { moved, events } = await chains.run([from, to], () =>
        moveUnread(deps, from, to, opts),
      );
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
  { keep, inUnit }: TransferOptions,
): Promise<{ moved: readonly InputRef[]; events: readonly DomainEvent[] }> {
  const { value, events } = await transact(deps.db, deps.clock, async (uow: InputsUnit) => {
    const { inputs } = reposFor(deps.repos, uow);
    const moved = await inputs.transfer(from, to, deps.clock.now(), keep);
    await inUnit?.(
      uow.trx,
      moved.map((r) => r.id),
    );
    for (const ref of moved) uow.recordEvent(inputStateChanged(deps, ref, to, "transferred"));
    return moved;
  });
  return { moved: value, events };
}
