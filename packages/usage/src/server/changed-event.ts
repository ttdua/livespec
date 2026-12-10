import { publishAfterCommit } from "@livespec/contracts/app";
import type { AppEventPayloads } from "@livespec/contracts";
import type { UsageDeps } from "./deps.ts";

type Changed = AppEventPayloads["usage.settings-changed"]["changed"];

/** Publishes `usage.settings-changed`; call only after the change is stored. */
export async function publishSettingsChanged(
  deps: Pick<UsageDeps, "bus" | "ids" | "clock" | "logger">,
  changed: Changed,
): Promise<void> {
  const event = {
    id: deps.ids.next("event"),
    type: "usage.settings-changed",
    occurredAt: deps.clock.now(),
    payload: { changed },
  } as const;
  await publishAfterCommit(deps.bus, [event], deps.logger);
}
