import { defused } from "./closing-keywords.ts";

const MAX_TITLE_CHARS = 120;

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
