import { err, ok, type Result } from "@livespec/contracts";
import { invalidUsageSettings, type InvalidUsageSettings } from "./issues.ts";

export type UsageSettings = { readonly retentionDays: number };

export type Versioned<T> = Readonly<{ version: number; value: T }>;

export const DEFAULT_USAGE_SETTINGS: UsageSettings = { retentionDays: 92 };

export const MAX_RETENTION_DAYS = 3650;

export function validateUsageSettings(raw: unknown): Result<UsageSettings, InvalidUsageSettings> {
  const days = (raw as { retentionDays?: unknown } | null)?.retentionDays;
  if (
    typeof days !== "number" ||
    !Number.isInteger(days) ||
    days < 1 ||
    days > MAX_RETENTION_DAYS
  ) {
    return err(
      invalidUsageSettings([
        {
          path: "retentionDays",
          message: `must be an integer 1-${MAX_RETENTION_DAYS}`,
        },
      ]),
    );
  }
  return ok({ retentionDays: days });
}
