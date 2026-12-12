import { isRecord } from "@livespec/contracts";

/** The value as a plain record, or `null` when it is not one. */
export const recordOrNull = (v: unknown): Record<string, unknown> | null =>
  isRecord(v) ? v : null;
