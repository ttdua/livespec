/** Parses stored JSON; a corrupt value throws an Error naming the table and key. */
export function parseJson<T>(text: string, owner: string, guard: (v: unknown) => v is T): T {
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    throw new Error(`corrupt ${owner}: invalid JSON`);
  }
  if (!guard(value)) throw new Error(`corrupt ${owner}: unexpected shape`);
  return value;
}

export const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);

export const isStrings = (v: unknown): v is string[] =>
  Array.isArray(v) && v.every((x) => typeof x === "string");
