/** Narrows unknown data (parsed JSON, stored rows, caught errors) to a non-array object. */
export function isRecord(value: unknown): value is Readonly<Record<string, unknown>> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

const LAST_C0_CONTROL = 0x1f;
const DELETE = 0x7f;

/** True when `text` holds an ASCII control character (C0 or DEL); the code-point form of `/[\x00-\x1f\x7f]/`. */
export function hasAsciiControl(text: string): boolean {
  for (const char of text) {
    const code = char.codePointAt(0) ?? 0;
    if (code <= LAST_C0_CONTROL || code === DELETE) return true;
  }
  return false;
}
