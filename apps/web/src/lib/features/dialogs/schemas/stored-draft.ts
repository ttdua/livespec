import * as v from "valibot";

/**
 * The draft kept in browser storage when it matches `schema`; a value that fails it
 * (written by another version, or edited by hand) reads as no draft.
 */
export function readStoredDraft<T>(
  schema: v.GenericSchema<unknown, T>,
  stored: unknown,
): T | undefined {
  const parsed = v.safeParse(schema, stored);
  return parsed.success ? parsed.output : undefined;
}
