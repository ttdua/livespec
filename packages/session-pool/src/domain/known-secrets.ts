const MASK = "***";
const SECRET_PART_MIN_CHARS = 4;

/** The characters of a text from `start` up to, not including, `end`. */
export type TextRange = { readonly start: number; readonly end: number };

type Range = TextRange & { readonly whole: boolean };

/** `text` with every line ending read as `\n`. */
export const readLineEndings = (text: string): string => text.replace(/\r\n?/g, "\n");

function occurrences(text: string, secret: string): Range[] {
  const found: Range[] = [];
  for (let at = text.indexOf(secret); at >= 0; at = text.indexOf(secret, at + 1)) {
    found.push({ start: at, end: at + secret.length, whole: true });
  }
  return found;
}

function longestPartLength(secret: string, found: (length: number) => boolean): number {
  for (let length = secret.length - 1; length >= SECRET_PART_MIN_CHARS; length--) {
    if (found(length)) return length;
  }
  return 0;
}

function partsAtEnd(text: string, secret: string): Range[] {
  return [text, text.trimEnd()].flatMap((edged) => {
    const length = longestPartLength(secret, (n) => edged.endsWith(secret.slice(0, n)));
    return length === 0 ? [] : [{ start: edged.length - length, end: edged.length, whole: false }];
  });
}

function partsAtStart(text: string, secret: string): Range[] {
  return [text, text.trimStart()].flatMap((edged) => {
    const length = longestPartLength(secret, (n) => edged.startsWith(secret.slice(-n)));
    const start = text.length - edged.length;
    return length === 0 ? [] : [{ start, end: start + length, whole: false }];
  });
}

function merged(ranges: readonly Range[]): Range[] {
  const out: Range[] = [];
  for (const next of ranges.toSorted((a, b) => a.start - b.start)) {
    const last = out.at(-1);
    if (last === undefined || next.start > last.end) {
      out.push(next);
      continue;
    }
    const end = Math.max(last.end, next.end);
    out[out.length - 1] = { start: last.start, end, whole: last.whole || next.whole };
  }
  return out;
}

/**
 * `text` without the known secrets and the `hidden` ranges, all found on the unchanged text: every
 * occurrence of a secret, and at either edge a beginning or end of one of at least 4 characters.
 * Touching or overlapping finds become one, replaced by `***` when it holds a whole secret or a
 * hidden range and removed otherwise. `text` must have `\n` line endings, as `readLineEndings`
 * gives, and `hidden` must be positions in it. Secrets are searched with `\n` line endings and
 * without their surrounding whitespace; one of only whitespace is ignored.
 */
export function withoutSecrets(
  text: string,
  secrets: readonly string[],
  hidden: readonly TextRange[],
): string {
  const found = secrets
    .map((secret) => readLineEndings(secret).trim())
    .filter((secret) => secret !== "")
    .flatMap((secret) => [
      ...occurrences(text, secret),
      ...partsAtEnd(text, secret),
      ...partsAtStart(text, secret),
    ]);
  const ranges = found.concat(hidden.map(({ start, end }) => ({ start, end, whole: true })));
  let out = "";
  let kept = 0;
  for (const { start, end, whole } of merged(ranges)) {
    out += text.slice(kept, start) + (whole ? MASK : "");
    kept = end;
  }
  return out + text.slice(kept);
}
