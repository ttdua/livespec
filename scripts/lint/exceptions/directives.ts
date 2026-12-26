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
const OPENER = /\/\/|\/\*|<!--/;

function nextOpener(text: string, from: number): { marker: string; index: number } | undefined {
  const found = OPENER.exec(text.slice(from));
  if (found === null) return undefined;
  return { marker: found[0], index: from + found.index };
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
  for (;;) {
    if (state !== undefined) {
      const end = text.indexOf(state, index);
      if (end < 0) return { open: state, code };
      index = end + state.length;
      state = undefined;
    } else {
      const opener = nextOpener(text, index);
      if (opener === undefined) return { open: undefined, code: code + text.slice(index) };
      code += text.slice(index, opener.index);
      if (opener.marker === "//") return { open: undefined, code };
      state = opener.marker === "/*" ? "*/" : "-->";
      index = opener.index + opener.marker.length;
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

function ruleText(name: string, rest: string): string {
  if (name === "nolint") {
    if (!rest.startsWith(":")) return "";
    const [list = ""] = rest.slice(1).trim().split(/\s/);
    return list;
  }
  const [head = ""] = rest.replace(/(\*\/|-->).*$/, "").split(/\s*--(?:\s|$)/);
  return head;
}

function refusalOf(name: string, rest: string): string | undefined {
  if (LATE_NAMES.includes(name.toLowerCase())) return LATE;
  if (name === "svelte-ignore" || name.startsWith("prettier-ignore")) return NO_END;
  if (name !== "nolint" && !name.endsWith("line")) return undefined;
  const rules = ruleText(name, rest)
    .split(/[\s,]+/)
    .filter((rule) => rule !== "");
  return rules.length === 0 || rules.includes("all") ? RULES : undefined;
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
    if (scanRow(text, open).code.trim() !== "") break;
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
