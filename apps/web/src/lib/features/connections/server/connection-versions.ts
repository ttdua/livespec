import type { EventBus } from "@livespec/contracts";
import { liveValue } from "#lib/server/live/live-value.ts";
import { watchAppEvents } from "#lib/server/live/watch-events.ts";
import type { ConnectionsView } from "./connections-view.ts";

/** Yields the connections version now and after every `forge.connection-changed` event. */
export function connectionVersions(
  view: Pick<ConnectionsView, "version">,
  bus: EventBus,
  abort: AbortSignal,
): AsyncGenerator<number> {
  return liveValue(
    async () => view.version(),
    watchAppEvents(bus, ["forge.connection-changed"], () => true),
    abort,
  );
}
