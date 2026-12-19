/**
 * Pure scans for the known flaky-test patterns (see `test-determinism.test.ts`).
 * Every function takes a file path and its source and returns 1-based line numbers
 * (or `{ line, ms }` for timeouts); none reads the file system.
 */

type Token = {
  readonly kind: "ident" | "num" | "punct" | "string" | "regex";
  readonly text: string;
  readonly start: number;
  readonly end: number;
};
type Comment = { readonly start: number; readonly end: number; readonly text: string };
type Scanned = { readonly tokens: Token[]; readonly comments: Comment[] };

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

/** Splits `source` into tokens and comments, so rules can ignore comments, strings, templates and regexes. */
export function scanSource(source: string): Scanned {
  const tokens: Token[] = [];
  const comments: Comment[] = [];
  const templateDepths: number[] = [];
  let depth = 0;
  let i = 0;
  const push = (kind: Token["kind"], start: number, end: number) =>
    tokens.push({ kind, text: source.slice(start, end), start, end });
  /** Reads template text from `from` up to the closing backtick or a `${`. */
  const readTemplate = (from: number): number => {
    let j = from;
    while (
      j < source.length &&
      source[j] !== "`" &&
      !(source[j] === "$" && source[j + 1] === "{")
    ) {
      j += source[j] === "\\" ? 2 : 1;
    }
    push("string", from, Math.min(j + (source[j] === "`" ? 1 : 0), source.length));
    if (source[j] !== "$") return j + 1;
    push("punct", j, j + 2);
    templateDepths.push(depth);
    return j + 2;
  };
  while (i < source.length) {
    const c = source[i] ?? "";
    const next = source[i + 1];
    if (/\s/.test(c)) i++;
    else if (c === "/" && next === "/") {
      const end = source.indexOf("\n", i);
      const stop = end === -1 ? source.length : end;
      comments.push({ start: i, end: stop, text: source.slice(i, stop) });
      i = stop;
    } else if (c === "/" && next === "*") {
      const close = source.indexOf("*/", i + 2);
      const stop = close === -1 ? source.length : close + 2;
      comments.push({ start: i, end: stop, text: source.slice(i, stop) });
      i = stop;
    } else if (c === '"' || c === "'") {
      const end = quotedEnd(source, i);
      push("string", i, end);
      i = end;
    } else if (c === "`") i = readTemplate(i + 1);
    else if (c === "/" && regexAllowed(tokens.at(-1))) {
      const end = regexEnd(source, i);
      push("regex", i, end);
      i = end;
    } else if (/\d/.test(c)) {
      NUMBER.lastIndex = i;
      const end = i + (NUMBER.exec(source)?.[0].length ?? 1);
      push("num", i, end);
      i = end;
    } else if (/[A-Za-z_$]/.test(c)) {
      IDENT.lastIndex = i;
      const end = i + (IDENT.exec(source)?.[0].length ?? 1);
      push("ident", i, end);
      i = end;
    } else if (c === "}" && templateDepths.at(-1) === depth) {
      templateDepths.pop();
      i = readTemplate(i + 1);
    } else {
      if (c === "{") depth++;
      else if (c === "}") depth--;
      push("punct", i, i + 1);
      i++;
    }
  }
  return { tokens, comments };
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

function lineAt(source: string, offset: number): number {
  let line = 1;
  for (let k = 0; k < offset; k++) if (source[k] === "\n") line++;
  return line;
}

function matchLines(source: string, text: string, pattern: RegExp): number[] {
  const lines = new Set<number>();
  for (const m of text.matchAll(pattern)) lines.add(lineAt(source, m.index));
  return [...lines];
}

/** R1: a timer or sleep call in code that fakes, seeds or supports tests. */
export function meaningTimers(_file: string, source: string): number[] {
  return matchLines(source, codeOnly(source), /\b(?:setTimeout|setInterval|sleep)\s*\(/g);
}

/** R2: a `Bun.serve` server is stopped, and later in the same test its url or port is fetched. */
export function freedPortCalls(_file: string, source: string): number[] {
  const code = codeOnly(source);
  const lines: number[] = [];
  for (const server of code.matchAll(/\b(?:const|let|var)\s+([\w$]+)\s*=\s*Bun\.serve\s*\(/g)) {
    const name = server[1] ?? "";
    for (const stop of code.matchAll(new RegExp(`\\b${name}\\.stop\\s*\\(`, "g"))) {
      const rest = code.slice(stop.index);
      const testEnd = rest.search(/\b(?:test|it)\s*\(/u);
      const scope = testEnd > 0 ? rest.slice(0, testEnd) : rest;
      if (new RegExp(`\\bfetch\\s*\\([^;]*\\b${name}\\.(?:url|port|hostname)\\b`).test(scope)) {
        lines.push(lineAt(source, stop.index));
      }
    }
  }
  return lines;
}

const EXECUTABLE_BITS = 0o111;

/** R3: a file gets an executable mode and the same file then passes the path to a spawn or exec call. */
export function writeThenExec(_file: string, source: string): number[] {
  const text = codeOnly(source);
  const lines: number[] = [];
  const marks: { index: number; path: string }[] = [];
  for (const m of text.matchAll(/\bchmod(?:Sync)?\s*\(\s*([\w$.]+)\s*,\s*(0[oO][0-7]+)/g)) {
    if ((Number(m[2]) & EXECUTABLE_BITS) !== 0) marks.push({ index: m.index, path: m[1] ?? "" });
  }
  for (const m of text.matchAll(
    /\bwriteFile(?:Sync)?\s*\(\s*([\w$.]+)\s*,[^;]*?\bmode:\s*(0[oO][0-7]+)/g,
  )) {
    if ((Number(m[2]) & EXECUTABLE_BITS) !== 0) marks.push({ index: m.index, path: m[1] ?? "" });
  }
  for (const { index, path } of marks) {
    const escaped = path.replace(/[.$]/g, "\\$&");
    const exec = new RegExp(
      `\\b(?:spawn|spawnSync|execFile|execFileSync|exec|execSync)\\s*\\([^;]*?(?<![\\w$.])${escaped}(?![\\w$])`,
    );
    if (exec.test(text.slice(index))) lines.push(lineAt(source, index));
  }
  return lines;
}

const TIMEOUT_FLOOR_MS = 5000;

/** R4: a numeric timeout over 5000 ms (`}, N)`, `{ timeout: N }`, `setDefaultTimeout(N)`) without a `// timeout:` reason. */
export function timeoutOverrides(_file: string, source: string): { line: number; ms: number }[] {
  const { tokens, comments } = scanSource(source);
  const consts = new Map<string, number>();
  tokens.forEach((t, k) => {
    const [name, eq, num, after] = tokens.slice(k + 1, k + 5);
    if (t.text !== "const" || name?.kind !== "ident" || eq?.text !== "=" || num?.kind !== "num")
      return;
    if (
      after === undefined ||
      after.text === ";" ||
      lineAt(source, after.start) > lineAt(source, num.start)
    ) {
      consts.set(name.text, Number(num.text.replace(/_/g, "")));
    }
  });
  const valueOf = (t: Token | undefined): number | undefined =>
    t?.kind === "num"
      ? Number(t.text.replace(/_/g, ""))
      : t?.kind === "ident"
        ? consts.get(t.text)
        : undefined;
  const reasonLines = new Set(
    comments
      .filter((c) => /\btimeout:/.test(c.text))
      .flatMap((c) => [lineAt(source, c.start), lineAt(source, c.end)]),
  );
  const found: { line: number; ms: number }[] = [];
  tokens.forEach((t, k) => {
    const [a, b, c] = tokens.slice(k + 1, k + 4);
    let value: Token | undefined;
    if (t.text === "}" && a?.text === "," && c?.text === ")") value = b;
    else if (
      t.text === "timeout" &&
      a?.text === ":" &&
      tokens[k - 1]?.text === "{" &&
      tokens[k - 2]?.text === ","
    )
      value = b;
    else if (t.text === "setDefaultTimeout" && a?.text === "(" && c?.text === ")") value = b;
    const ms = valueOf(value);
    if (value === undefined || ms === undefined || ms <= TIMEOUT_FLOOR_MS) return;
    const line = lineAt(source, value.start);
    if (!reasonLines.has(line) && !reasonLines.has(line - 1)) found.push({ line, ms });
  });
  return found;
}

const QUIET_HELPER = "tests/e2e/support/quiet.ts";

/** R5: a direct `waitForTimeout` call; only the `quietFor` helper may make one. */
export function bareWaits(file: string, source: string): number[] {
  if (file === QUIET_HELPER) return [];
  return matchLines(source, codeOnly(source), /\bwaitForTimeout\s*\(/g);
}

export type Keyed = { readonly file: string; readonly line: string };
export type Allowed = Keyed & { readonly count: number };

/** Trimmed text of 1-based `line` in `source`. */
export function trimmedLine(source: string, line: number): string {
  return (source.split("\n")[line - 1] ?? "").trim();
}

/**
 * Matches found offences against an allow-list keyed on file plus trimmed line.
 * `unlisted` names offences beyond their entry's count; `stale` names entries with more
 * count than offences found.
 */
export function reconcile(
  found: readonly Keyed[],
  allowed: readonly Allowed[],
): { unlisted: string[]; stale: string[] } {
  const key = (k: Keyed) => `${k.file}\u0000${k.line}`;
  const counts = new Map<string, number>();
  for (const f of found) counts.set(key(f), (counts.get(key(f)) ?? 0) + 1);
  const limits = new Map(allowed.map((a) => [key(a), a.count]));
  const unlisted = [...counts]
    .filter(([k, n]) => n > (limits.get(k) ?? 0))
    .map(([k]) => k.replace("\u0000", ": "));
  const stale = allowed
    .filter((a) => (counts.get(key(a)) ?? 0) < a.count)
    .map((a) => `${a.file}: ${a.line}`);
  return { unlisted, stale };
}
