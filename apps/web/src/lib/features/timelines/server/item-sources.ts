import type {
  DialogItemSource,
  DialogItemSources,
} from "#lib/features/dialogs/server/item-source.ts";
import { TIMELINE_STEP_KIND } from "../domain.ts";
import type { TimelineStamps } from "./timeline-stamps.ts";
import type { TimelineService } from "./timeline.service.ts";

type ItemReads = Pick<TimelineService, "item" | "version" | "detail">;

const liveSource = (
  kind: "change" | "shaping" | "session",
  service: ItemReads,
  stamps: Pick<TimelineStamps, "watch">,
): DialogItemSource => ({
  kind,
  load: (id) => service.item({ kind, id }),
  version: (id) => service.version({ kind, id }),
  watch: (id, onChange) => stamps.watch({ kind, id }, onChange),
});

/** Row details are read on demand; no dialog follows them. */
const stepSource = (service: ItemReads): DialogItemSource => ({
  kind: TIMELINE_STEP_KIND,
  load: (id) => service.detail(id),
  watch: () => () => undefined,
});

/** The item sources of the change, Shaping and session dialogs and of the timeline rows. */
export const createTimelineSources = (
  service: ItemReads,
  stamps: Pick<TimelineStamps, "watch">,
): DialogItemSources =>
  new Map(
    [
      liveSource("change", service, stamps),
      liveSource("shaping", service, stamps),
      liveSource("session", service, stamps),
      stepSource(service),
    ].map((source) => [source.kind, source]),
  );
