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

const longEnough = (secrets: readonly string[]): readonly string[] =>
  secrets.filter((secret) => secret.length >= MIN_SECRET_LENGTH);

/** Overlapping ranges are replaced as one, so no part of a secret is left behind. */
function replaceRanges(text: string, ranges: readonly Range[]): string {
  const merged: Range[] = [];
  for (const match of ranges.toSorted((a, b) => a.start - b.start)) {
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

/** Replaces every secret by `[redacted]`; all are matched against the original text. */
export function redactSecrets(text: string, secrets: readonly string[]): string {
  return replaceRanges(
    text,
    longEnough(secrets).flatMap((secret) => occurrences(text, secret)),
  );
}

/**
 * `redactSecrets` for a path that may be relative to `cwd`: a secret that is a path inside `cwd`
 * is also matched without `cwd`, only at the start and up to a path boundary, so a short rest does
 * not hit other names.
 */
export function redactPath(path: string, cwd: string, secrets: readonly string[]): string {
  const base = cwd.endsWith("/") ? cwd : `${cwd}/`;
  const known = longEnough(secrets);
  const relative = known
    .filter((secret) => secret.startsWith(base) && secret.length > base.length)
    .map((secret) => secret.slice(base.length))
    .filter((rest) => path === rest || path.startsWith(rest.endsWith("/") ? rest : `${rest}/`))
    .map((rest): Range => ({ start: 0, end: rest.length }));
  return replaceRanges(path, [
    ...relative,
    ...known.flatMap((secret) => occurrences(path, secret)),
  ]);
}
