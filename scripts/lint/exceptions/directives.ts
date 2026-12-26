import type { Finding } from "./registry.ts";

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

/** Whether the comment opened in `prefix` also closes in `rest`, the row after the directive name. */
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
  const rest = row.slice(column + name.length);
  const extend =
    name === "@ts-ignore" ||
    name === "@ts-expect-error" ||
    name.endsWith("next-line") ||
    (name === "nolint" && row.slice(0, start).trim() === "");
  const after = extend ? throughCode(rows.slice(index + 1)) : [];
  const content = [row, ...after]
    .map((text) => text.trim())
    .filter((text) => text !== "")
    .join("\n");
  const split = name.endsWith("line") && !staysOnRow(row.slice(start, column), rest);
  const refusal = refusalOf(name, rest) ?? (split ? ONE_LINE : undefined);
  const found = { file, line: index + 1, content };
  return refusal === undefined ? found : { ...found, refusal };
}

/**
 * Finds the suppression directives in `source`, the text of `file`. Each finding covers the
 * directive's row and, for a directive about later code, the rows up to the first one that is
 * neither blank nor a `//` comment. A directive with no fixed end, no named rule or, for a line
 * directive, a comment over several rows carries a `refusal`. Go files are read for `nolint` only,
 * every other file for the rest. Only `@ts-nocheck` is matched in any case.
 */
export function directiveFindings(file: string, source: string): readonly Finding[] {
  const rows = source.split(/\r\n|\r|\n/);
  const pattern = file.endsWith(".go") ? NOLINT : DISABLE;
  return rows.flatMap((row, index) =>
    [...row.matchAll(pattern)].map((match) => directiveAt(file, rows, index, match)),
  );
}
