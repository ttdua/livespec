import type { EventBus } from "@livespec/contracts";
import type {
  DialogItemSource,
  DialogItemSources,
} from "#lib/features/dialogs/server/item-source.ts";
import { watchEvents } from "#lib/server/live/watch-events.ts";
import { docKindOf, parseSpecDialogId, type SpecKind } from "../domain.ts";
import type { SpecsService } from "./specs.service.ts";
import { DOC_EVENTS } from "./specs-versions.ts";

function sourceOf(kind: SpecKind, service: SpecsService, bus: EventBus): DialogItemSource {
  return {
    kind,
    async load(id) {
      const parsed = parseSpecDialogId(id);
      return parsed === null ? null : service.item(kind, parsed.projectId, parsed.docId);
    },
    watch(id, onChange) {
      const parsed = parseSpecDialogId(id);
      if (parsed === null) return () => undefined;
      return watchEvents(bus, DOC_EVENTS, (e) => e.projectId === parsed.projectId)(onChange);
    },
  };
}

/** One dialog item source per spec kind. */
export function createSpecDialogSources(service: SpecsService, bus: EventBus): DialogItemSources {
  const kinds = Object.keys(docKindOf).filter((k): k is SpecKind => k in docKindOf);
  return new Map(kinds.map((kind) => [kind, sourceOf(kind, service, bus)]));
}
