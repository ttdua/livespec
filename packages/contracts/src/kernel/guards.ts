/** Narrows unknown data (parsed JSON, stored rows, caught errors) to a non-array object. */
export function isRecord(value: unknown): value is Readonly<Record<string, unknown>> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
