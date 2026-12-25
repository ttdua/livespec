const WORD_CHAR = /[\p{L}\p{N}]/u;
const KEYWORD = /(?<![\p{L}\p{N}])(?:close[sd]?|fix(?:es|ed)?|resolve[sd]?)(?![\p{L}\p{N}]):?/giu;

const HASH = "(?:#|&(?:num|#0*35|#x0*23);)";
const NUMBER = String.raw`(?:${HASH}|GH-)\d`;
const QUALIFIED = String.raw`[\w.-]{1,100}\/[\w.-]{1,100}${HASH}\d`;
const ISSUE_URL = String.raw`https?:\/\/\S{1,500}?\/(?:issues|pulls?)\/\d`;
const REFERENCE = new RegExp(`${NUMBER}|${QUALIFIED}|${ISSUE_URL}`, "iy");

const TAG_NAME = /<\/?[a-z][a-z\d-]*(?=[\s/>])/iy;
const CHARACTER_REFERENCE = /&(?:#\d+|#x[\da-f]+|[a-z][a-z\d]*);/iy;

const ESCAPED = String.raw`\\[^]`;
const PLAIN_ADDRESS = String.raw`(?:\\\S|\\(?=\s)|[^\s()\\])*`;
const LINK_ADDRESS = String.raw`(?:<(?:\\[^\n]|[^<>\n\\])*>|(?=[^\s)])${PLAIN_ADDRESS}(?:\(${PLAIN_ADDRESS}\)${PLAIN_ADDRESS})*)`;
const LINK_TITLE = String.raw`(?:"(?:${ESCAPED}|[^"\\])*"|'(?:${ESCAPED}|[^'\\])*'|\((?:${ESCAPED}|[^()\\])*\))`;
const LINK_TARGET = new RegExp(String.raw`\]\(\s*${LINK_ADDRESS}(?:\s+${LINK_TITLE})?\s*\)`, "y");

const GLUES_TO_REFS = /^[#\p{L}\p{N}]/u;

/** The end of the match of the sticky `pattern` at `at`, or 0. */
function matchEnd(pattern: RegExp, text: string, at: number): number {
  pattern.lastIndex = at;
  return pattern.test(text) ? pattern.lastIndex : 0;
}

/** For every position inside a tag, outside a quoted value, the end of that tag, or 0. */
function tagEndsOf(text: string): Uint32Array {
  const ends = new Uint32Array(text.length + 1);
  let unquoted = 0;
  let singleQuoted = 0;
  let doubleQuoted = 0;
  for (let i = text.length - 1; i >= 0; i--) {
    const char = text[i];
    if (char === ">") unquoted = i + 1;
    else if (char === "'") [unquoted, singleQuoted] = [singleQuoted, unquoted];
    else if (char === '"') [unquoted, doubleQuoted] = [doubleQuoted, unquoted];
    ends[i] = unquoted;
  }
  return ends;
}

/** For every `]` before a balanced `(…)` or a `[…]`, the end of that group; else 0. */
function groupEndsOf(text: string): Uint32Array {
  const ends = new Uint32Array(text.length + 1);
  const closed: number[] = [];
  let group = 0;
  let label = 0;
  for (let i = text.length - 1; i >= 0; i--) {
    const char = text[i];
    if (char === ")") closed.push(i + 1);
    else if (char === "(") group = closed.pop() ?? 0;
    else if (char === "]") {
      if (text[i + 1] === "(") ends[i] = group;
      else if (text[i + 1] === "[") ends[i] = label;
      label = i + 1;
    }
  }
  return ends;
}

/**
 * Marks with 1 every position from which an issue reference is reached over spaces, punctuation,
 * Markdown markup, HTML tags, HTML comments and character references only. Takes linear time.
 */
function referencesAhead(text: string): Uint8Array {
  const ahead = new Uint8Array(text.length + 1);
  const tagEnds = tagEndsOf(text);
  const groupEnds = groupEndsOf(text);
  let commentEnd = 0;

  const markupEnd = (at: number): number => {
    if (text.startsWith("<!--", at)) return commentEnd;
    const nameEnd = matchEnd(TAG_NAME, text, at);
    if (nameEnd > 0) return tagEnds[nameEnd] ?? 0;
    const targetEnd = matchEnd(LINK_TARGET, text, at);
    return targetEnd > 0 ? targetEnd : (groupEnds[at] ?? 0);
  };
  const isAhead = (at: number): boolean => {
    if (matchEnd(REFERENCE, text, at) > 0) return true;
    if (WORD_CHAR.test(String.fromCodePoint(text.codePointAt(at) ?? 0))) return false;
    const characterEnd = matchEnd(CHARACTER_REFERENCE, text, at);
    if (characterEnd > 0) return ahead[characterEnd] === 1;
    const end = markupEnd(at);
    return ahead[at + 1] === 1 || (end > 0 && ahead[end] === 1);
  };

  for (let i = text.length - 1; i >= 0; i--) {
    if (text.startsWith("-->", i + 2)) commentEnd = i + 5;
    if (isAhead(i)) ahead[i] = 1;
  }
  return ahead;
}

/**
 * Replaces every closing keyword, and a colon directly after it, with `Refs` when no word stands
 * between it and an issue reference, so that the forge closes nothing. The markup between them
 * stays.
 */
export function defused(text: string): string {
  const ahead = referencesAhead(text);
  return text.replace(KEYWORD, (keyword: string, at: number) => {
    const end = at + keyword.length;
    if (ahead[end] !== 1) return keyword;
    return GLUES_TO_REFS.test(text.slice(end, end + 1)) ? "Refs " : "Refs";
  });
}
