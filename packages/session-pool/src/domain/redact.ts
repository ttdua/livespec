/** Shorter values (`true`, `1`) would make the text unreadable and protect nothing. */
const MIN_SECRET_LENGTH = 8;

type Range = { readonly start: number; end: number };

const PATH_GOES_ON_BEFORE = /[\p{L}\p{M}\p{N}_.~]$/u;
const NAME_GOES_ON_AFTER = /^\.?[\p{L}\p{M}\p{N}_-]/u;

/** Whether the path at `range` is no part of a longer name; a full stop after it ends a sentence. */
function isWholePath(text: string, { start, end }: Range): boolean {
  if (PATH_GOES_ON_BEFORE.test(text.slice(Math.max(0, start - 2), start))) return false;
  return text[end - 1] === "/" || !NAME_GOES_ON_AFTER.test(text.slice(end, end + 3));
}

/** Where `secret` is in `text`; a short one, which only a form of a path can be, as a whole path. */
function occurrences(text: string, secret: string): Range[] {
  if (secret === "") return [];
  const found: Range[] = [];
  for (let at = text.indexOf(secret); at >= 0; at = text.indexOf(secret, at + 1)) {
    found.push({ start: at, end: at + secret.length });
  }
  return secret.length < MIN_SECRET_LENGTH ? found.filter((r) => isWholePath(text, r)) : found;
}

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

/**
 * Replaces every one of `secrets`, as `secretForms` gives them, by `[redacted]`; all are matched
 * against the original text.
 */
export function redactSecrets(text: string, secrets: readonly string[]): string {
  return replaceRanges(
    text,
    secrets.flatMap((secret) => occurrences(text, secret)),
  );
}

/** Without a trailing slash; the root is empty. */
const folderOf = (cwd: string): string => (cwd.endsWith("/") ? cwd.slice(0, -1) : cwd);

/** What follows the folder in a secret that is one of `folders` or a path inside it. */
const restsAfter = (secret: string, folders: readonly string[]): readonly string[] =>
  folders
    .filter((folder) => secret === folder || secret.startsWith(`${folder}/`))
    .map((folder) => secret.slice(folder.length));

const isRoot = (path: string): boolean => path === "" || path === "/";

/**
 * What to remove for `secrets`: each one that is long enough, and one that is a form of the working
 * directory or a path inside it in every form of `cwds`, however short that is.
 */
export function secretForms(
  secrets: readonly string[],
  cwds: readonly string[],
): readonly string[] {
  const folders = cwds.map(folderOf);
  return secrets
    .filter((secret) => secret.length >= MIN_SECRET_LENGTH)
    .flatMap((secret) => {
      const forms = restsAfter(secret, folders).flatMap((rest) => folders.map((f) => f + rest));
      return [...new Set([secret, ...forms.filter((form) => !isRoot(form))])];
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
  const relative = secrets
    .flatMap((secret) => restsAfter(secret, folders))
    .map((rest) => rest.slice(1))
    .filter((rest) => rest !== "")
    .filter((rest) => path === rest || path.startsWith(rest.endsWith("/") ? rest : `${rest}/`))
    .map((rest): Range => ({ start: 0, end: rest.length }));
  return replaceRanges(path, [
    ...relative,
    ...secrets.flatMap((secret) => occurrences(path, secret)),
  ]);
}
