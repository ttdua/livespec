/** Non-strings become "", which `parseId` rejects. */
export const asText = (v: unknown): string => (typeof v === "string" ? v : "");
