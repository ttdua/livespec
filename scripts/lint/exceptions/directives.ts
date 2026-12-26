import type { Finding } from "./registry.ts";

type Close = string | undefined;

type Row = { readonly number: number; readonly text: string; readonly open: Close };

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
const DISABLE = new RegExp(`${PREFIX}(${DISABLE_NAMES.join("|")})`, "g");
const NOLINT = new RegExp(`${PREFIX}(nolint)`, "g");
const LATE_NAMES: readonly string[] = ["oxlint-disable", "eslint-disable", "@ts-nocheck"];
const LATE = "it covers the rest of the file";
const NO_END = "it has no fixed end";
const RULES = "it must name its rules";
const RULE_NAME = /^(?:@[\w-]+\/)?[A-Za-z][\w/-]*$/;
const TOKEN = /\/\/|\/\*|<!--|["'`]/g;

type Token = { readonly marker: string; readonly index: number; readonly end: number };

/** Index just after the quote that closes the literal opened at `start` on `text`, or -1. */
function literalEnd(text: string, start: number): number {
  const quote = text.charAt(start);
  let index = start + 1;
  while (index < text.length) {
    const char = text.charAt(index);
    if (char === quote) return index + 1;
    index += char === "\\" ? 2 : 1;
  }
  return -1;
}

/**
 * Whether a quote at `start` opens a literal to skip. It must close on `text`, not follow a letter
 * or digit when it is an apostrophe, and not be a markup text (`<!--` inside it). It must also have
 * no `/` in the code before it on the row: a regular expression starts with `/`, so a quote inside
 * one then never hides a comment opener.
 */
function opensLiteral(text: string, start: number, slashBefore: boolean): boolean {
  const end = literalEnd(text, start);
  if (end < 0 || slashBefore) return false;
  if (text.charAt(start) === "'" && /[\p{L}\p{Nd}]/u.test(text.charAt(start - 1))) return false;
  return !text.slice(start, end).includes("<!--");
}

/**
 * The next comment opener or literal from `from`. `codeSeen` is the code before `from` on the row,
 * outside literals and comments. A quote that opens no literal is skipped.
 */
function nextToken(text: string, from: number, codeSeen: string): Token | undefined {
  const pattern = new RegExp(TOKEN.source, "g");
  pattern.lastIndex = from;
  for (let match = pattern.exec(text); match !== null; match = pattern.exec(text)) {
    const marker = match[0];
    if (marker !== "'" && marker !== '"' && marker !== "`") {
      return { marker, index: match.index, end: match.index + marker.length };
    }
    const slashBefore = (codeSeen + text.slice(from, match.index)).includes("/");
    if (opensLiteral(text, match.index, slashBefore)) {
      return { marker, index: match.index, end: literalEnd(text, match.index) };
    }
  }
  return undefined;
}

type Scan = { readonly open: Close; readonly code: string };

/**
 * Scans `text`, given the block comment still open before it: returns the block still open after
 * it and the text outside every comment. A line comment ends the scan.
 */
function scanRow(text: string, open: Close): Scan {
  let state = open;
  let index = 0;
  let code = "";
  let bare = "";
  for (;;) {
    if (state !== undefined) {
      const end = text.indexOf(state, index);
      if (end < 0) return { open: state, code };
      index = end + state.length;
      state = undefined;
    } else {
      const token = nextToken(text, index, bare);
      if (token === undefined) return { open: undefined, code: code + text.slice(index) };
      const outside = text.slice(index, token.index);
      code += outside;
      bare += outside;
      if (token.marker === "//") return { open: undefined, code };
      if (token.marker === "/*" || token.marker === "<!--") {
        state = token.marker === "/*" ? "*/" : "-->";
      } else {
        code += text.slice(token.index, token.end);
      }
      index = token.end;
    }
  }
}

function rowsOf(source: string): Row[] {
  const rows: Row[] = [];
  let open: Close = undefined;
  for (const [index, text] of source.split(/\r\n|\r|\n/).entries()) {
    rows.push({ number: index + 1, text, open });
    open = scanRow(text, open).open;
  }
  return rows;
}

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

/** Offset in `block` of the row that closes the comment, 0 when the comment ends on its own row. */
function commentEnd(block: readonly Row[], column: number, state: Close): number {
  if (state === undefined) return 0;
  const offset = block.findIndex(
    (row, index) => row.text.indexOf(state, index === 0 ? column : 0) >= 0,
  );
  return offset < 0 ? block.length - 1 : offset;
}

/** Rows from the first row after a comment up to and including the first row that holds code. */
function codeAfter(rows: readonly Row[]): string[] {
  const out: string[] = [];
  for (const { text, open } of rows) {
    const line = text.trim();
    if (line === "") continue;
    out.push(line);
    const scan = scanRow(text, open);
    if (scan.code.trim() !== "" && scan.open === undefined) break;
  }
  return out;
}

function directiveAt(
  file: string,
  row: Row,
  after: readonly Row[],
  match: RegExpMatchArray,
): Finding {
  const name = match[1] ?? "";
  const start = match.index ?? 0;
  const column = start + match[0].length - name.length;
  const rest = row.text.slice(column + name.length);
  const codeBefore = row.text.slice(0, start).trim() !== "";
  const extend =
    name === "@ts-ignore" ||
    name === "@ts-expect-error" ||
    name.endsWith("next-line") ||
    (name === "nolint" && !codeBefore);
  const block = [row, ...after];
  const before = scanRow(row.text.slice(0, column), row.open).open;
  const end = extend ? commentEnd(block, column, before) : 0;
  const comment = block.slice(0, end + 1).map((item) => item.text);
  const code = extend ? codeAfter(block.slice(end + 1)) : [];
  const content = [...comment, ...code]
    .map((text) => text.trim())
    .filter((text) => text !== "")
    .join("\n");
  const refusal = refusalOf(name, rest);
  const found = { file, line: row.number, content };
  return refusal === undefined ? found : { ...found, refusal };
}

/**
 * Finds the suppression directives in `source`, the text of `file`. Each finding covers the
 * directive with the code it applies to; a directive that has no fixed end or names no rule
 * carries a `refusal`. Go files are read for `nolint` only, every other file for the rest.
 * Only `@ts-nocheck` is matched in any case, because the type checker reads it so.
 */
export function directiveFindings(file: string, source: string): readonly Finding[] {
  const rows = rowsOf(source);
  const pattern = file.endsWith(".go") ? NOLINT : DISABLE;
  return rows.flatMap((row, index) =>
    [...row.text.matchAll(pattern)].map((match) =>
      directiveAt(file, row, rows.slice(index + 1), match),
    ),
  );
}
