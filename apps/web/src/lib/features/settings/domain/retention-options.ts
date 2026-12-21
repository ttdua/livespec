import type { OutboxRetentionDays } from "@livespec/projects";

/** The outbox retention choices as a `select` posts them: the value is the day count as a string. */
export const RETENTION_OPTIONS = [
  { days: 1, value: "1", label: "1 day" },
  { days: 7, value: "7", label: "7 days" },
  { days: 30, value: "30", label: "30 days" },
] as const satisfies readonly { days: OutboxRetentionDays; value: string; label: string }[];

/** The option value of a stored retention. */
export const retentionValue = (days: OutboxRetentionDays): "1" | "7" | "30" =>
  RETENTION_OPTIONS.find((option) => option.days === days)?.value ?? "30";
