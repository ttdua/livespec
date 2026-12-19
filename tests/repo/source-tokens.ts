/**
 * A small TypeScript tokenizer for the determinism scans: it separates code from comments,
 * strings, templates and regex literals. It is not a parser; it tracks only what a scan needs.
 */

export type Token = {
  readonly kind: "ident" | "num" | "punct" | "string" | "regex";
  readonly text: string;
  readonly start: number;
  readonly end: number;
};
export type Comment = { readonly start: number; readonly end: number; readonly text: string };
export type Scanned = { readonly tokens: Token[]; readonly comments: Comment[] };

const NUMBER =
  /(?:0[xX][0-9a-fA-F_]+|0[oO][0-7_]+|0[bB][01_]+|\d[\d_]*(?:\.[\d_]+)?(?:[eE][+-]?\d+)?)n?/y;
const IDENT = /[A-Za-z_$][\w$]*/y;
const REGEX_KEYWORDS = new Set([
  "return",
  "typeof",
  "case",
  "in",
  "of",
  "delete",
  "void",
  "throw",
  "new",
  "else",
  "do",
  "yield",
  "await",
]);

function regexAllowed(prev: Token | undefined): boolean {
  if (prev === undefined) return true;
  if (prev.kind === "punct") return ![")", "]", "}"].includes(prev.text);
  return prev.kind === "ident" && REGEX_KEYWORDS.has(prev.text);
}

/** End offset of a quoted string starting at `start`; an unterminated one ends at the line end. */
function quotedEnd(source: string, start: number): number {
  const quote = source[start];
  let i = start + 1;
  while (i < source.length && source[i] !== quote && source[i] !== "\n")
    i += source[i] === "\\" ? 2 : 1;
  return Math.min(i + 1, source.length);
}

/** End offset of a regex literal starting at `start`, flags included. */
function regexEnd(source: string, start: number): number {
  let i = start + 1;
  let inClass = false;
  for (; i < source.length && source[i] !== "\n"; i++) {
    const c = source[i];
    if (c === "\\") i++;
    else if (c === "[") inClass = true;
    else if (c === "]") inClass = false;
    else if (c === "/" && !inClass) break;
  }
  IDENT.lastIndex = i + 1;
  const flags = IDENT.exec(source);
  return flags?.index === i + 1 ? i + 1 + flags[0].length : i + 1;
}

/** End offset of the match of sticky `pattern` at `start`; one character when it does not match. */
function matchEnd(pattern: RegExp, source: string, start: number): number {
  pattern.lastIndex = start;
  return start + (pattern.exec(source)?.[0].length ?? 1);
}

/** Reads `source` once, left to right; `depth` and `templateDepths` pair each `${` with its `}`. */
class Lexer {
  private readonly tokens: Token[] = [];
  private readonly comments: Comment[] = [];
  private readonly templateDepths: number[] = [];
  private depth = 0;
  private i = 0;

  constructor(private readonly source: string) {}

  run(): Scanned {
    while (this.i < this.source.length) this.step();
    return { tokens: this.tokens, comments: this.comments };
  }

  private push(kind: Token["kind"], start: number, end: number): void {
    this.tokens.push({ kind, text: this.source.slice(start, end), start, end });
  }

  private step(): void {
    const c = this.source[this.i] ?? "";
    const next = this.source[this.i + 1];
    if (/\s/.test(c)) this.i++;
    else if (c === "/" && next === "/") this.lineComment();
    else if (c === "/" && next === "*") this.blockComment();
    else if (c === '"' || c === "'") this.take("string", quotedEnd(this.source, this.i));
    else if (c === "`") this.i = this.template(this.i + 1);
    else if (c === "/" && regexAllowed(this.tokens.at(-1)))
      this.take("regex", regexEnd(this.source, this.i));
    else if (/\d/.test(c)) this.take("num", matchEnd(NUMBER, this.source, this.i));
    else if (/[A-Za-z_$]/.test(c)) this.take("ident", matchEnd(IDENT, this.source, this.i));
    else if (c === "}" && this.templateDepths.at(-1) === this.depth) {
      this.templateDepths.pop();
      this.i = this.template(this.i + 1);
    } else this.punct(c);
  }

  private take(kind: Token["kind"], end: number): void {
    this.push(kind, this.i, end);
    this.i = end;
  }

  private punct(c: string): void {
    if (c === "{") this.depth++;
    else if (c === "}") this.depth--;
    this.take("punct", this.i + 1);
  }

  private comment(stop: number): void {
    this.comments.push({ start: this.i, end: stop, text: this.source.slice(this.i, stop) });
    this.i = stop;
  }

  private lineComment(): void {
    const end = this.source.indexOf("\n", this.i);
    this.comment(end === -1 ? this.source.length : end);
  }

  private blockComment(): void {
    const close = this.source.indexOf("*/", this.i + 2);
    this.comment(close === -1 ? this.source.length : close + 2);
  }

  /** Reads template text from `from` up to the closing backtick or a `${`; returns the next offset. */
  private template(from: number): number {
    const { source } = this;
    let j = from;
    while (
      j < source.length &&
      source[j] !== "`" &&
      !(source[j] === "$" && source[j + 1] === "{")
    ) {
      j += source[j] === "\\" ? 2 : 1;
    }
    this.push("string", from, Math.min(j + (source[j] === "`" ? 1 : 0), source.length));
    if (source[j] !== "$") return j + 1;
    this.push("punct", j, j + 2);
    this.templateDepths.push(this.depth);
    return j + 2;
  }
}

/** Splits `source` into tokens and comments, so rules can ignore comments, strings, templates and regexes. */
export function scanSource(source: string): Scanned {
  return new Lexer(source).run();
}

function blank(source: string, ranges: readonly { start: number; end: number }[]): string {
  const chars = source.split("");
  for (const { start, end } of ranges) {
    for (let k = start; k < end; k++) if (chars[k] !== "\n") chars[k] = " ";
  }
  return chars.join("");
}

/** `source` with comments, strings, templates and regex literals blanked out (offsets and newlines kept). */
export function codeOnly(source: string): string {
  const { tokens, comments } = scanSource(source);
  const literals = tokens.filter((t) => t.kind === "string" || t.kind === "regex");
  return blank(source, [...literals, ...comments]);
}

/** 1-based line of `offset` in `source`. */
export function lineAt(source: string, offset: number): number {
  let line = 1;
  for (let k = 0; k < offset; k++) if (source[k] === "\n") line++;
  return line;
}
