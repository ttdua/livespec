/** Parses JSON text; empty text is an `undefined` value, invalid text is not ok. */
export function parseJson(
  text: string,
): { readonly ok: true; readonly value: unknown } | { ok: false } {
  if (text === "") return { ok: true, value: undefined };
  try {
    return { ok: true, value: JSON.parse(text) };
  } catch {
    return { ok: false };
  }
}
