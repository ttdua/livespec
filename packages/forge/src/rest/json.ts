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

export function messageOf(text: string): string {
  const parsed = parseJson(text);
  if (parsed.ok && typeof parsed.value === "object" && parsed.value !== null) {
    const message = (parsed.value as { message?: unknown }).message;
    if (typeof message === "string") return message;
  }
  return "no message";
}
