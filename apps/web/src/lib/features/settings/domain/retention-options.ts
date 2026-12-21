import {
  DEFAULT_OUTBOX_RETENTION_DAYS,
  OUTBOX_RETENTION_CHOICES,
  type OutboxRetentionDays,
} from "@livespec/projects/retention";

const dayLabel = (days: OutboxRetentionDays): string => (days === 1 ? "1 day" : `${days} days`);

/** The outbox retention choices as a `select` posts them: the value is the day count as a string. */
export const RETENTION_OPTIONS = OUTBOX_RETENTION_CHOICES.map((days) => ({
  days,
  value: String(days),
  label: dayLabel(days),
}));

/** The option value of a stored retention. */
export const retentionValue = (days: OutboxRetentionDays): string =>
  RETENTION_OPTIONS.find((option) => option.days === days)?.value ??
  String(DEFAULT_OUTBOX_RETENTION_DAYS);
