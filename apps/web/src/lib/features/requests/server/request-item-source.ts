import { parseId, type EventBus, type RequestId } from "@livespec/contracts";
import type { DialogItemSource } from "#lib/features/dialogs/server/item-source.ts";
import { watchEvents } from "#lib/server/live/watch-events.ts";
import { REQUEST_DIALOG_EVENTS } from "../domain.ts";
import type { RequestViewsService } from "./request-views.service.ts";

/** `read` of the request `id`; `null` for an id that is no request id. */
async function ofRequest<T>(id: string, read: (id: RequestId) => Promise<T>): Promise<T | null> {
  const parsed = parseId("request", id);
  return parsed.ok ? read(parsed.value) : null;
}

/**
 * The dialog items of kind `request`, whose id is the request id. `watch` signals on every event
 * of `REQUEST_DIALOG_EVENTS`, whatever its request or project.
 */
export function createRequestItemSource(
  views: Pick<RequestViewsService, "item" | "version">,
  bus: EventBus,
): DialogItemSource {
  return {
    kind: "request",
    load: (id) => ofRequest(id, (requestId) => views.item(requestId)),
    version: (id) => ofRequest(id, (requestId) => views.version(requestId)),
    watch: (_id, onChange) => watchEvents(bus, REQUEST_DIALOG_EVENTS, () => true)(onChange),
  };
}
