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
const RULE_NAME = /^(?:@[\w-]+\/)?[A-Za-z][\w/-]*$/;
const TOKEN = /\/\/|\/\*|<!--|["'`]/g;
const WORD_CHARACTER = /[\p{L}\p{Nd}]/u;

/**
 * Index just after the literal that the quote at `start` opens on `text`. A quote opens none when it
 * does not close on `text`, holds `<!--`, or is an apostrophe after a letter or digit.
 */
function literalEnd(text: string, start: number): number | undefined {
  const quote = text.charAt(start);
  if (quote === "'" && WORD_CHARACTER.test(text.charAt(start - 1))) return undefined;
  for (let index = start + 1; index < text.length; index += text.charAt(index) === "\\" ? 2 : 1) {
    if (text.charAt(index) === quote) {
      return text.slice(start, index).includes("<!--") ? undefined : index + 1;
    }
  }
  return undefined;
}

type Scan = { readonly open: Close; readonly code: string };

/**
 * Scans `text`, given the block comment still open before it. Returns the block still open after
 * the row and the code outside every comment; a line comment ends the scan. No comment opens inside
 * a literal. After a `/` in the code, or a quote that opens no literal, the row has no more literals.
 */
function scanRow(text: string, open: Close): Scan {
  let state = open;
  let index = 0;
  let code = "";
  let literals = true;
  for (;;) {
    if (state !== undefined) {
      const end = text.indexOf(state, index);
      if (end < 0) return { open: state, code };
      index = end + state.length;
      state = undefined;
    } else {
      TOKEN.lastIndex = index;
      const match = TOKEN.exec(text);
      if (match === null) return { open: undefined, code: code + text.slice(index) };
      const [marker] = match;
      const outside = text.slice(index, match.index);
      code += outside;
      literals &&= !outside.includes("/");
      index = match.index + marker.length;
      if (marker === "//") return { open: undefined, code };
      if (marker === "/*") state = "*/";
      else if (marker === "<!--") state = "-->";
      else {
        const end: number | undefined = literals ? literalEnd(text, match.index) : undefined;
        literals = end !== undefined;
        code += text.slice(match.index, end ?? index);
        index = end ?? index;
      }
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

type Comment = { readonly close: Close; readonly oneRow: boolean };

/**
 * The comment that holds a directive: `close` ends a block comment and is `undefined` for a line
 * comment; `oneRow` says that the comment opens and closes on the directive's row. `prefix` is what
 * matched before the directive name, its first `/` left out when that one closes a block comment,
 * `before` the row up to the name and `rest` the row after it.
 */
function commentOf(prefix: string, before: string, rest: string, open: Close): Comment {
  const opened = scanRow(prefix, undefined).open;
  const state = scanRow(before, open).open ?? opened;
  const close = state ?? (/\/\/|\/\*|<!--/.test(prefix) ? undefined : "*/");
  const oneRow = close === undefined || (/\/\*|<!--/.test(prefix) && rest.includes(close));
  return { close, oneRow };
}

/** Offset in `block` of the row that closes the comment, 0 when the comment ends on its own row. */
function commentEnd(block: readonly Row[], column: number, state: Close): number {
  if (state === undefined) return 0;
  const offset = block.findIndex(
    (row, index) => row.text.indexOf(state, index === 0 ? column : 0) >= 0,
  );
  return offset < 0 ? block.length - 1 : offset;
}

/**
 * The non-blank rows after a comment, up to and including the first one that holds code and leaves no
 * block comment open.
 */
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
  const matchedPrefix = row.text.slice(start, column);
  const closesBlock = row.text.charAt(start - 1) === "*" && matchedPrefix.startsWith("//");
  const prefix = closesBlock ? matchedPrefix.slice(1) : matchedPrefix;
  const holder = commentOf(prefix, row.text.slice(0, column), rest, row.open);
  const end = extend ? commentEnd(block, column, holder.close) : 0;
  const comment = block.slice(0, end + 1).map((item) => item.text);
  const code = extend ? codeAfter(block.slice(end + 1)) : [];
  const content = [...comment, ...code]
    .map((text) => text.trim())
    .filter((text) => text !== "")
    .join("\n");
  const oneLine = name.endsWith("-disable-line") && !holder.oneRow ? ONE_LINE : undefined;
  const refusal = refusalOf(name, rest) ?? oneLine;
  const found = { file, line: row.number, content };
  return refusal === undefined ? found : { ...found, refusal };
}

/**
 * Finds the suppression directives in `source`, the text of `file`. Each finding covers the
 * directive and the code it applies to; a directive with no fixed end or no named rule carries a
 * `refusal`. Go files are read for `nolint` only, every other file for the rest. Only
 * `@ts-nocheck` is matched in any case.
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
