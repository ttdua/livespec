import type { EventBus, ProjectId } from "@livespec/contracts";
import { liveValue } from "#lib/server/live/live-value.ts";
import { watchEvents } from "#lib/server/live/watch-events.ts";
import type { SpecsService } from "./specs.service.ts";

export const DOC_EVENTS = [
  "doc.delta-changed",
  "doc.locks-changed",
  "doc.version-created",
] as const;

/** The docs version of a project: the current value, then each change caused by its own doc events. */
export function specsVersions(
  service: Pick<SpecsService, "version">,
  bus: EventBus,
  p: ProjectId,
  abort: AbortSignal,
): AsyncGenerator<string> {
  return liveValue(
    () => service.version(p),
    watchEvents(bus, DOC_EVENTS, (e) => e.projectId === p),
    abort,
  );
}
