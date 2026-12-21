export const OUTBOX_RETENTION_CHOICES = [1, 7, 30] as const;
export type OutboxRetentionDays = (typeof OUTBOX_RETENTION_CHOICES)[number];
export const DEFAULT_OUTBOX_RETENTION_DAYS: OutboxRetentionDays = 30;
