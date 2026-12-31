import { EVENT_TYPES, type EventType } from "@livespec/contracts";
import type { RequestView } from "@livespec/requests";
import { withPanelVersion } from "#lib/features/dialogs/domain.ts";

const DIALOG_EVENT_NAMES: ReadonlySet<EventType> = new Set([
  "doc.version-created",
  "doc.delta-changed",
  "change.step-recorded",
  "units.changed",
  "reviews.changed",
  "forge-item.changed",
]);

/** The events after which a request dialog's live version may differ. */
export const REQUEST_DIALOG_EVENTS: readonly EventType[] = EVENT_TYPES.filter(
  (type) =>
    type.startsWith("request.") || type.startsWith("shaping.") || DIALOG_EVENT_NAMES.has(type),
);

/** The answer form's content, in a form that changes exactly when the banner must show. */
function canonical(r: RequestView): string {
  const answerable = r.state.stage === "open" && !r.state.awaitingRevision;
  if (!answerable) return JSON.stringify([r.version]);
  const findings = (r.findings ?? [])
    .map((f) => [f.id, f.disposition ?? null, f.open] as const)
    .toSorted(([a], [b]) => a.localeCompare(b));
  return JSON.stringify([r.version, r.contentVersion, findings]);
}

/** The live version of a request dialog: its content, then the message count as the panel part. */
export const requestVersion = (r: RequestView, digest: (s: string) => string): string =>
  withPanelVersion(digest(canonical(r)), r.thread.length);
