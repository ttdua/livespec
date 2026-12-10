import type { EventBus, IdGenerator, Logger } from "@livespec/contracts";
import { publishAfterCommit } from "@livespec/contracts/app";
import type { AccountRef } from "../domain/account.ts";

/** Publishes `forge.connection-changed`; call only after the change is stored. */
export async function publishConnectionChanged(
  d: { bus: EventBus; ids: IdGenerator; logger: Logger },
  ref: AccountRef,
  occurredAt: Date,
): Promise<void> {
  const event = {
    id: d.ids.next("event"),
    type: "forge.connection-changed",
    occurredAt,
    payload: { connectionKey: ref },
  } as const;
  await publishAfterCommit(d.bus, [event], d.logger);
}
