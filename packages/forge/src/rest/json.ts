import { isRecord } from "@livespec/contracts";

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
  if (parsed.ok && isRecord(parsed.value)) {
    const message = parsed.value["message"];
    if (typeof message === "string") return message;
  }
  return "no message";
}
