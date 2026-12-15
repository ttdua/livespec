import type { DecisionRecord } from "../records.ts";

/** An effort record written by a trigger decision; records without triggers are ignored. */
export const isTriggered = (r: DecisionRecord): boolean =>
  r.kind === "effort" && (r.triggers?.length ?? 0) > 0;
