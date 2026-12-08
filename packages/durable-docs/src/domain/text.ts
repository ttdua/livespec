/** Orders strings by Unicode code point, independent of locale. */
export function compareCodePoints(a: string, b: string): number {
  const ia = a[Symbol.iterator]();
  const ib = b[Symbol.iterator]();
  for (;;) {
    const x = ia.next();
    const y = ib.next();
    if (x.done === true) return y.done === true ? 0 : -1;
    if (y.done === true) return 1;
    const d = (x.value.codePointAt(0) ?? 0) - (y.value.codePointAt(0) ?? 0);
    if (d !== 0) return d < 0 ? -1 : 1;
  }
}

/** CRLF and lone CR → LF and trailing whitespace trimmed. */
export function normaliseText(text: string): string {
  return text.replaceAll(/\r\n?/g, "\n").trimEnd();
}
