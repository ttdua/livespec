import type { TimelineRef } from "./types.ts";

/** One row or unit step of a timeline, by its row key. */
export type TimelineStepRef = Readonly<{ ref: TimelineRef; key: string }>;

/** The dialog item kind of a row's detail. */
export const TIMELINE_STEP_KIND = "timeline-step";

const STEP_ID = /^(change|shaping)~([^~]+)~(.+)$/;

/** The dialog item id of a row's detail: `<change|shaping>~<subject id>~<row key>`. */
export const timelineStepId = (ref: TimelineRef, key: string): string =>
  `${ref.kind}~${ref.id}~${key}`;

/** Reads a `timelineStepId` back; `undefined` when malformed. */
export function parseTimelineStepId(raw: string): TimelineStepRef | undefined {
  const [, kind, id, key] = STEP_ID.exec(raw) ?? [];
  if (kind === undefined || id === undefined || key === undefined) return undefined;
  return { ref: { kind: kind === "change" ? "change" : "shaping", id }, key };
}
