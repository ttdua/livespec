/** Shorter values (`true`, `1`) would make the text unreadable and protect nothing. */
const MIN_SECRET_LENGTH = 8;

type Range = { readonly start: number; end: number };

function occurrences(text: string, secret: string): Range[] {
  const found: Range[] = [];
  for (let at = text.indexOf(secret); at >= 0; at = text.indexOf(secret, at + 1)) {
    found.push({ start: at, end: at + secret.length });
  }
  return found;
}

/**
 * Replaces every secret by `[redacted]`. All are matched against the original text and
 * overlapping matches are replaced as one, so no part of a secret is left behind.
 */
export function redactSecrets(text: string, secrets: readonly string[]): string {
  const matches = secrets
    .filter((secret) => secret.length >= MIN_SECRET_LENGTH)
    .flatMap((secret) => occurrences(text, secret))
    .toSorted((a, b) => a.start - b.start);
  const merged: Range[] = [];
  for (const match of matches) {
    const last = merged.at(-1);
    if (last !== undefined && match.start < last.end) last.end = Math.max(last.end, match.end);
    else merged.push({ ...match });
  }
  let out = "";
  let copied = 0;
  for (const { start, end } of merged) {
    out += `${text.slice(copied, start)}[redacted]`;
    copied = end;
  }
  return out + text.slice(copied);
}
