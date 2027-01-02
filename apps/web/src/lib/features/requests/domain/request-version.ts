import { EVENT_TYPES, type EventType } from "@livespec/contracts";
import type { RequestView } from "@livespec/requests";
import type { UnitsView } from "@livespec/units";
import { withPanelVersion } from "#lib/features/dialogs/domain.ts";

const DIALOG_EVENT_NAMES: ReadonlySet<EventType> = new Set([
  "doc.version-created",
  "doc.delta-changed",
  "change.step-recorded",
  "units.changed",
  "reviews.changed",
  "forge-item.changed",
  "verify.started",
  "verify.finished",
]);

/** The events after which a request dialog's live version may differ. */
export const REQUEST_DIALOG_EVENTS: readonly EventType[] = EVENT_TYPES.filter(
  (type) =>
    type.startsWith("request.") || type.startsWith("shaping.") || DIALOG_EVENT_NAMES.has(type),
);

/** The request takes an answer now. */
export const isAnswerable = ({ state }: Pick<RequestView, "state">): boolean =>
  state.stage === "open" && !state.awaitingRevision;

/**
 * The base runs of a plan as a part of the live version: it differs when a run starts or ends.
 * The dialog and the view of a Plan gate both take it from here, so that their versions agree.
 */
export const runProgress = ({ units }: Pick<UnitsView, "units">): string =>
  JSON.stringify(
    units
      .filter((unit) => !unit.dropped)
      .map(({ id, baseRun }) => {
        if (baseRun.state === "missing") return [id];
        if (baseRun.state === "running") return [id, baseRun.runId];
        return [id, baseRun.result.runId ?? null, baseRun.result.outcome];
      }),
  );

/** The answer form's content, in a form that changes exactly when the banner must show. */
function canonical(r: RequestView, progress: string): string {
  if (!isAnswerable(r)) return JSON.stringify([r.version]);
  const findings = (r.findings ?? [])
    .map((f) => [f.id, f.disposition ?? null, f.open] as const)
    .toSorted(([a], [b]) => a.localeCompare(b));
  return JSON.stringify([r.version, r.contentVersion, findings, progress]);
}

/** The live version of a request dialog: its content, then the message count as the panel part. */
export const requestVersion = (
  r: RequestView,
  digest: (s: string) => string,
  progress = "",
): string => withPanelVersion(digest(canonical(r, progress)), r.thread.length);
