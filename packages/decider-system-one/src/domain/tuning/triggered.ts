import type { DecisionRecord } from "../records.ts";

/** An effort record written by a trigger decision; records without triggers are ignored. */
export const isTriggered = (r: DecisionRecord): boolean =>
  r.kind === "effort" && (r.triggers?.length ?? 0) > 0;

/** An effort record the rules answered because only one level was offered (a non-null answer). */
export const isPolicyRecord = (r: DecisionRecord): boolean =>
  r.kind === "effort" && r.entry === "rules" && r.answer !== null;
