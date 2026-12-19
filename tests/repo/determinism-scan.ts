/**
 * Pure scans for the known flaky-test patterns (see `test-determinism.test.ts`).
 * Every function takes a file path and its source and returns 1-based line numbers
 * (or `{ line, ms }` for timeouts); none reads the file system.
 */

import { codeOnly, lineAt, scanSource, type Comment, type Token } from "./source-tokens";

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

/** Module-level `const NAME = <number>` values, which a timeout argument may name. */
function moduleConsts(source: string, tokens: readonly Token[]): Map<string, number> {
  const consts = new Map<string, number>();
  tokens.forEach((t, k) => {
    const [name, eq, num, after] = tokens.slice(k + 1, k + 5);
    if (t.text !== "const" || name?.kind !== "ident" || eq?.text !== "=" || num?.kind !== "num")
      return;
    const endsStatement =
      after === undefined ||
      after.text === ";" ||
      lineAt(source, after.start) > lineAt(source, num.start);
    if (endsStatement) consts.set(name.text, Number(num.text.replace(/_/g, "")));
  });
  return consts;
}

/** Lines a `// timeout:` comment covers: its own last line and the line after. */
function reasonLines(source: string, comments: readonly Comment[]): Set<number> {
  return new Set(
    comments
      .filter((c) => /\btimeout:/.test(c.text))
      .flatMap((c) => [lineAt(source, c.start), lineAt(source, c.end)]),
  );
}

/** The token holding the timeout of a `}, N)`, `{ timeout: N }` or `setDefaultTimeout(N)` form that starts at `tokens[k]`. */
function timeoutArgument(tokens: readonly Token[], k: number): Token | undefined {
  const t = tokens[k];
  const [a, b, c] = tokens.slice(k + 1, k + 4);
  if (t?.text === "}" && a?.text === "," && c?.text === ")") return b;
  if (t?.text === "setDefaultTimeout" && a?.text === "(" && c?.text === ")") return b;
  const opensObject = tokens[k - 1]?.text === "{" && tokens[k - 2]?.text === ",";
  if (t?.text === "timeout" && a?.text === ":" && opensObject) return b;
  return undefined;
}

/** R4: a numeric timeout over 5000 ms (`}, N)`, `{ timeout: N }`, `setDefaultTimeout(N)`) without a `// timeout:` reason. */
export function timeoutOverrides(_file: string, source: string): { line: number; ms: number }[] {
  const { tokens, comments } = scanSource(source);
  const consts = moduleConsts(source, tokens);
  const reasons = reasonLines(source, comments);
  const valueOf = (t: Token | undefined): number | undefined => {
    if (t?.kind === "num") return Number(t.text.replace(/_/g, ""));
    return t?.kind === "ident" ? consts.get(t.text) : undefined;
  };
  const found: { line: number; ms: number }[] = [];
  tokens.forEach((_, k) => {
    const value = timeoutArgument(tokens, k);
    const ms = valueOf(value);
    if (value === undefined || ms === undefined || ms <= TIMEOUT_FLOOR_MS) return;
    const line = lineAt(source, value.start);
    if (!reasons.has(line) && !reasons.has(line - 1)) found.push({ line, ms });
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
