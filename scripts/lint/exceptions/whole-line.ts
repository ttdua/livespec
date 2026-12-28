/** U+2028 or U+2029: ends a line for the type checker, but does not split this checker's rows. */
export const SEPARATOR = /[\u2028\u2029]/;

const CATCH = /^\} catch (?:\([\p{ID_Start}$_][\p{ID_Continue}$]*\) )?\{\}$/u;
const SCRIPT_END = /[;,]$/;
const GO_END = /[\p{L}\p{N}_"')\]},]$/u;
const HIDING = /[/`]/;
const QUOTED = /(["'])(?:\\.|(?!\1)[^\\])*\1/g;
const QUOTE = /["']/;
const PAIRS: Readonly<Record<string, string>> = { ")": "(", "]": "[", "}": "{" };
const ANGLE_PAIRS: Readonly<Record<string, string>> = { ...PAIRS, ">": "<" };
const BRACKET = /[()[\]{}]/g;
const ANGLE_BRACKET = /[()[\]{}<]|(?<!=)>/g;

/**
 * Whether every bracket `code` opens is closed in it, in the right order. A closing bracket with
 * nothing open belongs to an earlier line. With `angles`, `<` and `>` count as brackets too.
 */
function closesItsBrackets(code: string, angles: boolean): boolean {
  const pairs = angles ? ANGLE_PAIRS : PAIRS;
  const open: string[] = [];
  for (const [bracket] of code.matchAll(angles ? ANGLE_BRACKET : BRACKET)) {
    const opener = pairs[bracket];
    if (opener === undefined) open.push(bracket);
    else if (open.length > 0 && open.pop() !== opener) return false;
  }
  return open.length === 0;
}

/**
 * Whether `line`, the text of a covered line without the directive's comment, holds the whole
 * statement or element, judged from that text alone; `go` tells whether it is Go. False in every
 * case of doubt.
 */
export function isWholeLine(line: string, go: boolean): boolean {
  if (SEPARATOR.test(line)) return false;
  const code = line.trim();
  if (HIDING.test(code)) return false;
  const ends = go ? GO_END.test(code) : SCRIPT_END.test(code) || CATCH.test(code);
  if (!ends) return false;
  const angles = code.endsWith(",");
  const bracket = angles ? /[()[\]{}<>]/ : /[()[\]{}]/;
  const quoted = code.match(QUOTED) ?? [];
  if (quoted.some((text) => bracket.test(text))) return false;
  const bare = code.replace(QUOTED, "0");
  return !QUOTE.test(bare) && closesItsBrackets(bare, angles);
}
