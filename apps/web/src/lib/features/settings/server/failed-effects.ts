import type { FailedEffectRow } from "@livespec/store";
import type { FailedEffectView } from "../settings.types.ts";

/** A failed effect as the page shows it; the failure time travels as an ISO string. */
export const toFailedEffectView = (row: FailedEffectRow): FailedEffectView => ({
  id: row.id,
  kind: row.kind,
  idempotencyKey: row.idempotencyKey,
  lastError: row.lastError,
  failedAt: row.failedAt.toISOString(),
});
