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

const folderOf = (cwd: string): string => (cwd.endsWith("/") ? cwd : `${cwd}/`);

/** The part of a secret path inside each of the folders that hold it. */
const restsIn = (secret: string, folders: readonly string[]): readonly string[] =>
  folders
    .filter((folder) => secret.startsWith(folder) && secret.length > folder.length)
    .map((folder) => secret.slice(folder.length));

/**
 * The secrets, with one that is a path inside a form of the working directory given in every form
 * of `cwds`.
 */
export function secretForms(
  secrets: readonly string[],
  cwds: readonly string[],
): readonly string[] {
  const folders = cwds.map(folderOf);
  return secrets.flatMap((secret) => {
    const forms = restsIn(secret, folders).flatMap((rest) => folders.map((f) => `${f}${rest}`));
    return [...new Set([secret, ...forms])];
  });
}

/**
 * `redactSecrets` for a path that may be relative to one of `cwds`, the forms of the working
 * directory: a secret that is a path inside one is also matched without it, only at the start and
 * up to a path boundary, so a short rest does not hit other names.
 */
export function redactPath(
  path: string,
  cwds: readonly string[],
  secrets: readonly string[],
): string {
  const folders = cwds.map(folderOf);
  const known = longEnough(secrets);
  const relative = known
    .flatMap((secret) => restsIn(secret, folders))
    .filter((rest) => path === rest || path.startsWith(rest.endsWith("/") ? rest : `${rest}/`))
    .map((rest): Range => ({ start: 0, end: rest.length }));
  return replaceRanges(path, [
    ...relative,
    ...known.flatMap((secret) => occurrences(path, secret)),
  ]);
}
