import type { TunedValue, TuningHistoryEntry } from "./types.ts";

const UNDOABLE = new Set(["tune", "revert", "user"]);

const num = (v: number | undefined): string => (v === undefined ? "none" : String(v));

function valueText(v: TunedValue): string {
  if ("lowerMargin" in v) return String(v.lowerMargin);
  if ("lowMax" in v) return `${v.lowMax}/${v.mediumMax}/${v.highMax}`;
  return `${num(v.basicMax)}/${v.broadMax}/${num(v.frontierMin)}`;
}

function reasonOf(entry: Omit<TuningHistoryEntry, "line">): string {
  const m = entry.metrics;
  if (m.reason !== undefined) return m.reason;
  if (m.distance !== undefined) return `${Math.round(m.distance * 10) / 10} points out of band`;
  if (m.flipFlopShare !== undefined) return `flip-flops ${Math.round(m.flipFlopShare * 10) / 10}%`;
  return entry.cause;
}

/** The display line of a history entry; ` · undo` only for an applied tune, revert or user entry. */
export function lineOf(entry: Omit<TuningHistoryEntry, "line">): string {
  const head = `decider tune: ${entry.mode} ${entry.parameter} ${valueText(entry.from)} → ${valueText(entry.to)} (${reasonOf(entry)})`;
  return entry.applied && UNDOABLE.has(entry.cause) ? `${head} · undo` : head;
}
