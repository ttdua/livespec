const MAX_TITLE_CHARS = 120;

const WORD = String.raw`[\p{L}\p{N}]`;
const KEYWORD = String.raw`(?<!${WORD})(?:close[sd]?|fix(?:es|ed)?|resolve[sd]?)(?!${WORD})`;
const GAP = String.raw`[^\p{L}\p{N}]{0,200}`;
const NUMBER = String.raw`(?:#|GH-)\d`;
const QUALIFIED = String.raw`[\w.-]{1,100}\/[\w.-]{1,100}#\d`;
const ISSUE_URL = String.raw`https?:\/\/\S{1,500}?\/(?:issues|pulls?)\/\d`;

const CLOSING = new RegExp(`${KEYWORD}(?=${GAP}(?:${NUMBER}|${QUALIFIED}|${ISSUE_URL})):?`, "giu");

const GLUES_TO_REFS = /^[#\p{L}\p{N}]/u;

/**
 * Replaces every closing keyword, and a colon directly after it, that has at most 200 characters
 * other than letters and digits before an issue reference, so the forge closes nothing.
 */
const defused = (text: string): string =>
  text.replace(CLOSING, (keyword: string, at: number) =>
    GLUES_TO_REFS.test(text.slice(at + keyword.length, at + keyword.length + 1)) ? "Refs " : "Refs",
  );

function titleOf(name: string, summary: string): string {
  const [firstLine = ""] = summary.split("\n", 1);
  const line = firstLine.trim();
  const title = defused(line === "" ? name : `${name}: ${line}`);
  const chars = Array.from(title);
  if (chars.length <= MAX_TITLE_CHARS) return title;
  return `${chars
    .slice(0, MAX_TITLE_CHARS - 1)
    .join("")
    .trimEnd()}…`;
}

export type PullText = Readonly<{ title: string; body: string; refs: string }>;

/**
 * The text written to the forge for a change: a title of at most 120 characters, the body, and
 * one `Refs #<n>` line per issue in ascending order. None of it closes an issue.
 */
export function pullText(
  input: Readonly<{
    name: string;
    summary: string;
    deltaLines: readonly string[];
    issues: readonly number[];
  }>,
): PullText {
  const summary = input.summary.trim();
  const refs = [...new Set(input.issues)]
    .toSorted((a, b) => a - b)
    .map((n) => `Refs #${n}`)
    .join("\n");
  const delta = input.deltaLines.length === 0 ? "No spec change." : input.deltaLines.join("\n");
  const body = [summary, delta, refs].filter((part) => part !== "").join("\n\n");
  return { title: titleOf(input.name, summary), body: defused(body), refs };
}
