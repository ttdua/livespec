/** Helpers for reading untrusted batch items. */
export type Raw = Record<string, unknown>;

export const isRecord = (v: unknown): v is Raw =>
  typeof v === "object" && v !== null && !Array.isArray(v);

/** A non-blank string, or `undefined`. */
export const text = (v: unknown): string | undefined =>
  typeof v === "string" && v.trim() !== "" ? v : undefined;

export const str = (v: unknown): string | undefined => (typeof v === "string" ? v : undefined);

export const field = (v: unknown, key: string): unknown => (isRecord(v) ? v[key] : undefined);
