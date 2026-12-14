import type { UsageRecord } from "@livespec/contracts";
import { parseModelId } from "./model-id.ts";

export const USAGE_GROUPINGS = [
  "day",
  "provider",
  "model",
  "tier",
  "role",
  "project",
  "change",
  "phase",
  "agent",
] as const;

export type UsageGrouping = (typeof USAGE_GROUPINGS)[number];

const dayFormats = new Map<string, Intl.DateTimeFormat>();

/** `en-CA` with numeric parts renders `YYYY-MM-DD`; one formatter per time zone. */
function dayFormat(timeZone: string): Intl.DateTimeFormat {
  let format = dayFormats.get(timeZone);
  if (format === undefined) {
    format = new Intl.DateTimeFormat("en-CA", {
      timeZone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    });
    dayFormats.set(timeZone, format);
  }
  return format;
}

/** The row key of a record for one grouping; `null` when the record lacks the attribute. */
export function groupKey(
  record: UsageRecord,
  groupBy: UsageGrouping,
  timeZone: string,
): string | null {
  switch (groupBy) {
    case "day":
      return dayFormat(timeZone).format(record.at);
    case "provider":
      return parseModelId(record.modelId).provider ?? record.agentId ?? null;
    case "model":
      return record.modelId;
    case "tier":
      return record.tier ?? null;
    case "role":
      return record.role;
    case "project":
      return record.projectId;
    case "change":
      return record.changeId ?? null;
    case "phase":
      return record.phaseKind ?? null;
    case "agent":
      return record.agentId ?? null;
    default:
      throw new Error(`unknown grouping ${String(groupBy satisfies never)}`);
  }
}
