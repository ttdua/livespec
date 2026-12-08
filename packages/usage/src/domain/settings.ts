import { domainError, err, ok, type DomainError, type Result } from "@livespec/contracts";

export type UsageSettings = { readonly retentionDays: number };

export type Versioned<T> = Readonly<{ version: number; value: T }>;

export const DEFAULT_USAGE_SETTINGS: UsageSettings = { retentionDays: 92 };

export const MAX_RETENTION_DAYS = 3650;

export function validateUsageSettings(
  raw: unknown,
): Result<UsageSettings, DomainError<"invalid-settings">> {
  const days = (raw as { retentionDays?: unknown } | null)?.retentionDays;
  if (
    typeof days !== "number" ||
    !Number.isInteger(days) ||
    days < 1 ||
    days > MAX_RETENTION_DAYS
  ) {
    return err(
      domainError("invalid-settings", `retentionDays must be an integer 1-${MAX_RETENTION_DAYS}`),
    );
  }
  return ok({ retentionDays: days });
}
