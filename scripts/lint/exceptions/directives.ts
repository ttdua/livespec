import type { Finding } from "./registry.ts";
import { isWholeLine, SEPARATOR } from "./whole-line.ts";

/** Pattern that matches `name` in every mix of upper and lower case. */
const anyCase = (name: string): string =>
  name.replace(/[a-z]/g, (letter) => `[${letter}${letter.toUpperCase()}]`);

const DISABLE_NAMES = [
  "oxlint-disable-next-line",
  "oxlint-disable-line",
  "oxlint-disable",
  "eslint-disable-next-line",
  "eslint-disable-line",
  "eslint-disable",
  "@ts-ignore",
  "@ts-expect-error",
  anyCase("@ts-nocheck"),
  "svelte-ignore",
  "prettier-ignore-start",
  "prettier-ignore",
];

const PREFIX = String.raw`(?:^|\/\/|\/\*|<!--)[\s\u0085\/*]*`;
const DISABLE = new RegExp(
  String.raw`(?:${PREFIX}|[\u2028\u2029][\s\u0085\/*]*)(${DISABLE_NAMES.join("|")})`,
  "g",
);
const NOLINT = new RegExp(`${PREFIX}(nolint)`, "g");
const LATE_NAMES: readonly string[] = ["oxlint-disable", "eslint-disable", "@ts-nocheck"];
const LATE = "it covers the rest of the file";
const NO_END = "it has no fixed end";
const RULES = "it must name its rules";
const ONE_LINE = "the comment must stay on one line";
const WHOLE = "the covered line must hold the whole statement";
const ALONE = "the comment must stand alone on its line";
const RULE_NAME = /^(?:@[\w-]+\/)?[A-Za-z][\w/-]*$/;

/**
 * The rule names a directive lists. A list ends at a token that starts with `-`, which begins the
 * reason; a Go `nolint` list is the one word after the colon.
 */
function ruleNames(name: string, rest: string): string[] {
  if (name === "nolint") {
    if (!rest.startsWith(":")) return [];
    const [list = ""] = rest.slice(1).split(/\s/);
    return list.split(",").filter((rule) => rule !== "");
  }
  const words = rest
    .replace(/(\*\/|-->).*$/, "")
    .split(/[\s,]+/)
    .filter((word) => word !== "");
  const reason = words.findIndex((word) => word.startsWith("-"));
  return reason < 0 ? words : words.slice(0, reason);
}

function refusalOf(name: string, rest: string): string | undefined {
  if (LATE_NAMES.includes(name.toLowerCase())) return LATE;
  if (name === "svelte-ignore" || name.startsWith("prettier-ignore")) return NO_END;
  if (name !== "nolint" && !name.endsWith("line")) return undefined;
  const rules = ruleNames(name, rest);
  const named = rules.length > 0 && rules.every((rule) => RULE_NAME.test(rule));
  return named && !rules.includes("all") ? undefined : RULES;
}

/** Whether the comment opened in `prefix` also closes in `rest`, the row after the name. */
function staysOnRow(prefix: string, rest: string): boolean {
  if (prefix.includes("/*")) return rest.includes("*/");
  if (prefix.includes("<!--")) return rest.includes("-->");
  return prefix.includes("//");
}

/** The rows of `rows` through the first one that is neither blank nor a `//` comment. */
function throughCode(rows: readonly string[]): readonly string[] {
  const end = rows.findIndex((row) => {
    const line = row.trim();
    return line !== "" && !line.startsWith("//");
  });
  return end < 0 ? rows : rows.slice(0, end + 1);
}

/** What closes the comment that holds the end of `prefix`, `undefined` for a line comment. */
function closerOf(prefix: string): string | undefined {
  const opener = /\/\/|\/\*|<!--/g;
  for (let match = opener.exec(prefix); match !== null; match = opener.exec(prefix)) {
    if (match[0] === "//") return undefined;
    const closer = match[0] === "/*" ? "*/" : "-->";
    const end = prefix.indexOf(closer, opener.lastIndex);
    if (end < 0) return closer;
    opener.lastIndex = end + closer.length;
  }
  return undefined;
}

/** The row without the directive's comment, which starts at `start` and is named at `column`. */
function outsideComment(row: string, start: number, column: number): string {
  const before = row.slice(0, start);
  const closer = closerOf(row.slice(start, column));
  if (closer === undefined) return before;
  const end = row.indexOf(closer, column);
  return end < 0 ? before : before + row.slice(end + closer.length);
}

/** A directive found in a row of a file. */
type Directive = {
  readonly name: string;
  readonly row: string;
  /** Index in `row` of the match: the comment opener or line separator before the name. */
  readonly start: number;
  /** Index in `row` of the name. */
  readonly column: number;
  /** The rows covered after `row`; `undefined` for a directive about its own row only. */
  readonly after: readonly string[] | undefined;
};

/** Whether the directive called `name`, with `before` ahead of it on its row, covers later rows. */
function coversLaterRows(name: string, before: string): boolean {
  if (name === "nolint") return before.trim() === "";
  return name === "@ts-ignore" || name === "@ts-expect-error" || name.endsWith("next-line");
}

/** Whether `row`, trimmed, is exactly one comment: `//`, a block comment or a markup comment. */
function isOneComment(row: string): boolean {
  const line = row.trim();
  if (line.startsWith("//")) return !SEPARATOR.test(line);
  const closer = line.startsWith("/*") ? "*/" : line.startsWith("<!--") ? "-->" : undefined;
  return closer !== undefined && line.indexOf(closer) === line.length - closer.length;
}

/**
 * Whether the covered line holds the whole statement: the last row of `after` or, without `after`,
 * `row` outside the directive's comment. False when `after` is empty, and when a line separator
 * stands in a row of `after` or behind the name, or anywhere in `row` without `after`.
 */
function holdsWholeStatement({ name, row, start, column, after }: Directive): boolean {
  const go = name === "nolint";
  if (after === undefined) {
    const own = go ? row.slice(0, start) : outsideComment(row, start, column);
    return !SEPARATOR.test(row) && isWholeLine(own, go);
  }
  const covered = after.at(-1);
  const read = [row.slice(column + name.length), ...after];
  return covered !== undefined && !read.some((t) => SEPARATOR.test(t)) && isWholeLine(covered, go);
}

/** Why the directive cannot be approved, `undefined` when it can. */
function refusalFor(directive: Directive): string | undefined {
  const { name, row, start, column, after } = directive;
  const rest = row.slice(column + name.length);
  const refusal = refusalOf(name, rest);
  if (refusal !== undefined) return refusal;
  if (name.endsWith("line") && !staysOnRow(row.slice(start, column), rest)) return ONE_LINE;
  if (after !== undefined && name !== "nolint" && !isOneComment(row)) return ALONE;
  return holdsWholeStatement(directive) ? undefined : WHOLE;
}

function directiveAt(
  file: string,
  rows: readonly string[],
  index: number,
  match: RegExpMatchArray,
): Finding {
  const name = match[1] ?? "";
  const row = rows[index] ?? "";
  const start = match.index ?? 0;
  const column = start + match[0].length - name.length;
  const after = coversLaterRows(name, row.slice(0, start))
    ? throughCode(rows.slice(index + 1))
    : undefined;
  const content = [row, ...(after ?? [])]
    .map((text) => text.trim())
    .filter((text) => text !== "")
    .join("\n");
  const refusal = refusalFor({ name, row, start, column, after });
  const found = { file, line: index + 1, content };
  return refusal === undefined ? found : { ...found, refusal };
}

/**
 * Finds the suppression directives in `source`, the text of `file`. Each finding covers the
 * directive's row and, for a directive about later code, the rows up to the first one that is
 * neither blank nor a `//` comment. A directive with no fixed end, no named rule or, for a line
 * directive, a comment over several rows, for a directive about later code a comment that does not
 * stand alone on its row, or a covered line that does not hold the whole statement, carries a
 * `refusal`. Go files are read for `nolint` only, every other file for the rest. Only
 * `@ts-nocheck` is matched in any case.
 */
export function directiveFindings(file: string, source: string): readonly Finding[] {
  const rows = source.split(/\r\n|\r|\n/);
  const pattern = file.endsWith(".go") ? NOLINT : DISABLE;
  return rows.flatMap((row, index) =>
    [...row.matchAll(pattern)].map((match) => directiveAt(file, rows, index, match)),
  );
}
