/**
 * Pure scans for the known flaky-test patterns (see `test-determinism.test.ts`).
 * Every function takes a file path and its source and returns 1-based line numbers
 * (or `{ line, ms }` for timeouts); none reads the file system.
 *
 * Heuristic limits (the scans are lexical, not a type-aware analysis):
 * - R2 (`freedPortCalls`) follows only `const|let|var name = Bun.serve(` and a later
 *   `name.stop(` then `fetch(... name.url|port|hostname)` before the next `test(`/`it(` in the
 *   same file; an aliased, returned or helper-wrapped server is not seen.
 * - R3 (`writeThenExec`) pairs `chmod`/`writeFile` mode to a spawn/exec call by the same
 *   identifier or member path after it in the file; a path built by a function or reached through
 *   another variable is not seen, and a call in another file is not seen.
 * - R4 (`timeoutOverrides`) reads numeric literals, module `const NAME = <number>` and sums of
 *   them (an unresolved identifier in a sum counts as 0, so the sum is a lower bound); a value from
 *   a function call, a `const` in another file or an object spread is not seen. `timeout:` counts
 *   only inside an object that is an argument of `test`, `it`, `describe` or a hook; a trailing
 *   number counts only for those calls.
 * - R6 (`injectedDeadlines`) sees a `timeoutMs: <numeric literal>` written inside the test case, only
 *   when the case asserts a timeout, and a numeric literal passed for a `timeoutMs` parameter of a
 *   helper declared in the same file (`function name(` or `const name = (`), whatever the case
 *   asserts. A deadline from a const, a spread, a parameter default, an options object of a helper or
 *   a helper in another file is not seen. A parameter not named exactly `timeoutMs` is not seen, a
 *   comparison (`<`, `>`) inside an argument shifts the position, and `ManualTimers` is matched by
 *   its text only. A test case is the text from one `test(`/`it(` call to the next, so a helper
 *   defined between tests belongs to the test before it, and a `ManualTimers` created in a hook or
 *   at describe level is not seen (a false positive: inline it or list it).
 * - R7 (`ownWebBuilds`, `nestedWebBuilds`) reads only a literal argv array passed to `spawn` or
 *   `spawnSync`; a command built from variables, a shell string or `Bun.$` is not seen.
 *   `nestedWebBuilds` accepts a whole file once it calls `requirePreparedWebBuild(` anywhere.
 * - R9 (`lateRequestListeners`) sees only a literal `.navigate(` or `.reload(` then
 *   `trackRequests(` or `trackRemote(`, in one test case; a navigation or a tracker inside a helper
 *   is not seen, nor is a request missing from the names given to `openLoaded`. A tracker is taken
 *   to see every screen, so a navigation of another client before it is reported too.
 * - R10 (`droppedPollEffects`) sees only an optional call written inside the `setInterval(...)` call;
 *   a drop behind an `if`, in a named callback or in a method the poll calls is not seen.
 * - R11 (`bareNavigations`) sees only a member call written as `.navigate(` or `.reload(`;
 *   `screen["navigate"](...)`, a method taken as a value and a navigation inside a helper outside
 *   `tests/journeys/` are not seen. Other ways to load a document (`back`, `forward`, a link or a
 *   form the step submits, `evaluate`) are not reported.
 * - R12 (`hardcodedOrigins`) sees only the text `127.0.0.1:` followed by digits; `localhost`, `[::1]`
 *   and a port joined from parts are not seen.
 * - R13 (`earlyReadyChecks`) sees only a check named `ready` after a literal `.navigate(` or
 *   `.reload(` of the same function; it proves that the helper waits for the hydration, not for the
 *   first reads. A test's own `expect` after a navigation is not reported. A navigation inside a
 *   block or a callback that closes before the check (`if (fresh) { await s.navigate("/"); }`,
 *   `test.step("open", () => s.navigate("/"))`) is not seen, nor is a check that is not awaited in
 *   place (`return ready(screen)`, `() => ready(screen)`). A wait for the hydration inside such a
 *   block or callback does not count (a false positive: move it out). The body of an arrow function
 *   without braces is taken to end at the next `,`, `;` or closing bracket.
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
    const name = escapeRegExp(server[1] ?? "");
    for (const stop of code.matchAll(new RegExp(`(?<![\\w$.])${name}\\.stop\\s*\\(`, "g"))) {
      const rest = code.slice(stop.index);
      const testEnd = rest.search(/\b(?:test|it)\s*\(/u);
      const scope = testEnd > 0 ? rest.slice(0, testEnd) : rest;
      if (
        new RegExp(`\\bfetch\\s*\\([^;]*(?<![\\w$.])${name}\\.(?:url|port|hostname)\\b`).test(scope)
      ) {
        lines.push(lineAt(source, stop.index));
      }
    }
  }
  return lines;
}

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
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
    const escaped = escapeRegExp(path);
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

type Timeout = { readonly at: Token; readonly ms: number };

/** `NUM` or `CONST` operand: its value, or `undefined` for anything else. */
function operand(t: Token | undefined, consts: ReadonlyMap<string, number>): number | undefined {
  if (t?.kind === "num") return Number(t.text.replace(/_/g, ""));
  return t?.kind === "ident" ? consts.get(t.text) : undefined;
}

/** A term of a sum: a number, a known const, or an unknown identifier (lower bound 0). */
function term(t: Token | undefined, consts: ReadonlyMap<string, number>): number | undefined {
  const known = operand(t, consts);
  return known ?? (t?.kind === "ident" ? 0 : undefined);
}

/**
 * Reads `term (+ term)*` from `tokens[from]`; returns its sum, its first token and the index
 * after it. A lone identifier that is not a known const gives `undefined`; in a sum an unknown
 * identifier counts as 0, so the result is a lower bound (`IDLE_MS + 120_000` is at least 120000).
 */
function sumAt(
  tokens: readonly Token[],
  from: number,
  consts: ReadonlyMap<string, number>,
): (Timeout & { readonly next: number }) | undefined {
  const first = tokens[from];
  const head = term(first, consts);
  if (first === undefined || head === undefined) return undefined;
  let ms = head;
  let next = from + 1;
  while (tokens[next]?.text === "+") {
    const more = term(tokens[next + 1], consts);
    if (more === undefined) return undefined;
    ms += more;
    next += 2;
  }
  const isSum = next > from + 1;
  return isSum || operand(first, consts) !== undefined ? { at: first, ms, next } : undefined;
}

const TEST_CALLEES = new Set([
  "test",
  "it",
  "describe",
  "beforeAll",
  "beforeEach",
  "afterAll",
  "afterEach",
]);

/** Index of the nearest `open` token before `before` that no `close` token before `before` has closed; -1 if none. */
function enclosingOpen(
  tokens: readonly Token[],
  before: number,
  open: string,
  close: string,
): number {
  let depth = 0;
  for (let j = before - 1; j >= 0; j--) {
    if (tokens[j]?.text === close) depth++;
    else if (tokens[j]?.text === open && depth-- === 0) return j;
  }
  return -1;
}

/** Whether the `(` at `tokens[open]` starts a `test(...)`, `it.skip(...)` or similar call. */
function opensTestCall(tokens: readonly Token[], open: number): boolean {
  const owner = tokens[open - 2]?.text === "." ? tokens[open - 3] : tokens[open - 1];
  return owner !== undefined && TEST_CALLEES.has(owner.text);
}

/**
 * Whether the `timeout` property at `tokens[k]` sits in an object literal that is an argument
 * of a test call (`test("x", fn, { timeout: N })`). A row such as `[{ timeout: 7000 }]` has no
 * test call around it, so it does not count.
 */
function inTestOptions(tokens: readonly Token[], k: number): boolean {
  if (!["{", ","].includes(tokens[k - 1]?.text ?? "")) return false;
  const brace = enclosingOpen(tokens, k, "{", "}");
  const call = enclosingOpen(tokens, brace, "(", ")");
  return (
    brace > 0 && ["(", ","].includes(tokens[brace - 1]?.text ?? "") && opensTestCall(tokens, call)
  );
}

/** The timeout of a `}, N)`, `), N)` (test call), `{ timeout: N }` or `setDefaultTimeout(N)` form that starts at `tokens[k]`. */
function timeoutAt(
  tokens: readonly Token[],
  k: number,
  consts: ReadonlyMap<string, number>,
): Timeout | undefined {
  const t = tokens[k];
  const after = (from: number, ends: readonly string[]) => {
    const sum = sumAt(tokens, from, consts);
    return sum !== undefined && ends.includes(tokens[sum.next]?.text ?? "") ? sum : undefined;
  };
  if (
    tokens[k + 1]?.text === "," &&
    (t?.text === "}" || (t?.text === ")" && endsTestArgument(tokens, k)))
  )
    return after(k + 2, [")"]);
  if (t?.text === "setDefaultTimeout" && tokens[k + 1]?.text === "(") return after(k + 2, [")"]);
  if (t?.text === "timeout" && tokens[k + 1]?.text === ":" && inTestOptions(tokens, k))
    return after(k + 2, [",", "}"]);
  return undefined;
}

/** `tokens[k]` is the `)` ending a call that is itself an argument of a test call (`test("x", () => f(), N)`). */
function endsTestArgument(tokens: readonly Token[], k: number): boolean {
  const inner = enclosingOpen(tokens, k, "(", ")");
  return inner > 0 && opensTestCall(tokens, enclosingOpen(tokens, inner, "(", ")"));
}

/** R4: a numeric timeout over 5000 ms (`}, N)`, `{ timeout: N }`, `setDefaultTimeout(N)`) without a `// timeout:` reason. */
export function timeoutOverrides(_file: string, source: string): { line: number; ms: number }[] {
  const { tokens, comments } = scanSource(source);
  const consts = moduleConsts(source, tokens);
  const reasons = reasonLines(source, comments);
  const found: { line: number; ms: number }[] = [];
  tokens.forEach((_, k) => {
    const timeout = timeoutAt(tokens, k, consts);
    if (timeout === undefined || timeout.ms <= TIMEOUT_FLOOR_MS) return;
    const line = lineAt(source, timeout.at.start);
    if (!reasons.has(line) && !reasons.has(line - 1)) found.push({ line, ms: timeout.ms });
  });
  return found;
}

const QUIET_HELPER = "tests/e2e/support/quiet-window.ts";

/**
 * R5: in an e2e or journey spec, a direct `waitForTimeout`, `setTimeout(` or `Bun.sleep(`;
 * negative windows go through `quietFor`, polls through `expect.poll`. Files under `support/`
 * are R1's: only `waitForTimeout` is flagged there, and `quietFor` itself is exempt.
 */
export function bareWaits(file: string, source: string): number[] {
  if (file === QUIET_HELPER) return [];
  const code = codeOnly(source);
  if (file.includes("/support/")) return matchLines(source, code, /\bwaitForTimeout\s*\(/g);
  return matchLines(source, code, /\b(?:waitForTimeout|setTimeout|Bun\.sleep)\s*\(/g);
}

/** R12: a fixed loopback origin; every run serves the app on a port it picks itself. */
export function hardcodedOrigins(_file: string, source: string): number[] {
  return matchLines(source, source, /127\.0\.0\.1:\d+/g);
}

const OPEN_PAGE_HELPER = "e2e/pending.ts";

/**
 * R11: a journey that calls `navigate` or `reload` itself. They resolve at DOMContentLoaded and
 * `load`, so the next step can act on a page that has not hydrated; `openPage` waits for the marker.
 */
export function bareNavigations(file: string, source: string): number[] {
  if (file === OPEN_PAGE_HELPER) return [];
  return matchLines(source, codeOnly(source), /\.\s*(?:navigate|reload)\s*\(/g);
}

// `test.step` is a part of its test case, not a new one.
const TEST_CASE_START = /(?<![\w$.])(?:test|it)(?!\.step\b)(?:\.\w+)*\s*\(/g;

/** First token of each comma-separated item of the list whose `(` is `tokens[open]`. */
function listItems(tokens: readonly Token[], open: number): (Token | undefined)[] {
  const items = [tokens[open + 1]];
  let depth = 0;
  for (let k = open; k < tokens.length; k++) {
    const text = tokens[k]?.text ?? "";
    const isArrow = text === ">" && tokens[k - 1]?.text === "=";
    if (["(", "[", "{", "<"].includes(text)) depth++;
    else if ([")", "]", "}", ">"].includes(text) && !isArrow && --depth === 0) break;
    else if (text === "," && depth === 1) items.push(tokens[k + 1]);
  }
  return items;
}

/** Functions declared in the file that take a `timeoutMs` parameter, with its position. */
function deadlineHelpers(tokens: readonly Token[]): Map<string, number> {
  const helpers = new Map<string, number>();
  tokens.forEach((t, k) => {
    const name = tokens[k + 1];
    if (name?.kind !== "ident") return;
    let open = k + 2;
    if (t.text === "const" && tokens[open]?.text === "=") {
      open += tokens[open + 1]?.text === "async" ? 2 : 1;
    } else if (t.text !== "function") return;
    if (tokens[open]?.text !== "(") return;
    const position = listItems(tokens, open).findIndex((p) => p?.text === "timeoutMs");
    if (position >= 0) helpers.set(name.text, position);
  });
  return helpers;
}

/** Offsets of numeric literals passed as the deadline of a helper declared in the same file. */
function helperDeadlines(source: string): number[] {
  const { tokens } = scanSource(source);
  const helpers = deadlineHelpers(tokens);
  return tokens.flatMap((t, k) => {
    const position = helpers.get(t.text);
    if (position === undefined || tokens[k + 1]?.text !== "(") return [];
    if ([".", "function"].includes(tokens[k - 1]?.text ?? "")) return [];
    const deadline = listItems(tokens, k + 1)[position];
    return deadline?.kind === "num" ? [deadline.start] : [];
  });
}

/**
 * R6: a test case without a `ManualTimers` that passes a numeric `timeoutMs` literal and asserts a
 * timeout outcome (`"timeout"` or `timedOut`), or passes a numeric deadline through a helper
 * parameter whatever it asserts. A loaded host can expire such a deadline before the agent, server
 * or side effect the test reads has started.
 */
export function injectedDeadlines(_file: string, source: string): number[] {
  const code = codeOnly(source);
  const throughHelper = helperDeadlines(source);
  const starts = [0, ...[...code.matchAll(TEST_CASE_START)].map((m) => m.index)];
  const lines: number[] = [];
  starts.forEach((start, k) => {
    const end = starts[k + 1] ?? code.length;
    const testCase = code.slice(start, end);
    if (testCase.includes("ManualTimers")) return;
    const offsets = throughHelper.filter((at) => at >= start && at < end);
    if (/["']timeout["']|\btimedOut\b/.test(source.slice(start, end))) {
      for (const m of testCase.matchAll(/\btimeoutMs:\s*\d/g)) offsets.push(start + m.index);
    }
    lines.push(...offsets.map((at) => lineAt(source, at)));
  });
  return lines;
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

const WEB_BUILD_ARGV = [
  /"@livespec\/web"[^\]]*"build"/,
  /"--cwd"\s*,\s*"apps\/web"[^\]]*"build"/,
  /"vite"\s*,\s*"build"/,
];

/**
 * R7: a spawn of the web build. Parallel workers each building it collide on Vite's one-build
 * lock; tests use the build `task build:web` prepared. Sees only a literal argv array.
 */
export function ownWebBuilds(_file: string, source: string): number[] {
  const code = codeOnly(source);
  const lines: number[] = [];
  for (const call of code.matchAll(/\b(?:Bun\.)?spawn(?:Sync)?\s*\(\s*\[/g)) {
    const argv = source.slice(call.index, source.indexOf("]", call.index) + 1);
    if (WEB_BUILD_ARGV.some((pattern) => pattern.test(argv))) {
      lines.push(lineAt(source, call.index));
    }
  }
  return lines;
}

const WEB_BUILDING_TASK =
  /"(?:test|test:unit|check|build|build:web|e2e|e2e:technical:replay|e2e:technical:record)"/;

/**
 * R7: a spawn of a task that depends on `build:web`. With a stale checksum the nested task
 * rebuilds the web app while parallel workers read the output, so the file must first call
 * `requirePreparedWebBuild`.
 */
export function nestedWebBuilds(_file: string, source: string): number[] {
  const code = codeOnly(source);
  if (/\brequirePreparedWebBuild\s*\(/.test(code)) return [];
  const lines: number[] = [];
  for (const call of code.matchAll(/\b(?:Bun\.)?spawn(?:Sync)?\s*\(\s*\[/g)) {
    const argv = source.slice(call.index, source.indexOf("]", call.index) + 1);
    if (/\[\s*"task"/.test(argv) && WEB_BUILDING_TASK.test(argv)) {
      lines.push(lineAt(source, call.index));
    }
  }
  return lines;
}

/** Source text from the `(` at `open` to its matching `)` (end of text when unbalanced). */
function callText(code: string, source: string, open: number): string {
  let depth = 0;
  for (let i = open; i < code.length; i++) {
    if (code[i] === "(") depth++;
    else if (code[i] === ")" && --depth === 0) return source.slice(open, i + 1);
  }
  return source.slice(open);
}

/**
 * R8: a spawn of `["git", …]` whose call spreads `...process.env` without `withoutGitEnv(`.
 * A git hook exports `GIT_DIR`, `GIT_INDEX_FILE` and `GIT_WORK_TREE`; a test git child that
 * inherits them runs against the real repository. Sees only a literal argv array that starts
 * with `"git"` and a literal `...process.env` in the same call.
 */
export function gitEnvLeaks(_file: string, source: string): number[] {
  const code = codeOnly(source);
  const lines: number[] = [];
  for (const call of code.matchAll(/\b(?:Bun\.)?spawn(?:Sync)?\s*\(/g)) {
    const open = call.index + call[0].length - 1;
    const text = callText(code, source, open);
    if (!/^\(\s*\[\s*"git"/.test(text)) continue;
    if (/\.\.\.\s*process\.env\b/.test(text) && !text.includes("withoutGitEnv(")) {
      lines.push(lineAt(source, call.index));
    }
  }
  return lines;
}

/**
 * R9: a test case starts a request tracker after a plain navigation. A live query opened in an
 * effect can send its request after `data-hydrated`, so a page load request may be counted as caused
 * by the action; `openLoaded` waits for those requests by name.
 */
export function lateRequestListeners(_file: string, source: string): number[] {
  const code = codeOnly(source);
  const starts = [...code.matchAll(TEST_CASE_START)].map((m) => m.index);
  const events = /\bopenLoaded\s*\(|\.\s*(?:navigate|reload)\s*\(/g;
  return [...code.matchAll(/(?<![\w$])(?:trackRequests|trackRemote)\s*\(/g)].flatMap((m) => {
    const start = starts.findLast((at) => at < m.index) ?? 0;
    const last = [...code.slice(start, m.index).matchAll(events)].at(-1)?.[0];
    return last === undefined || last.startsWith("openLoaded") ? [] : [lineAt(source, m.index)];
  });
}

/**
 * R10: an optional call (`a?.b(`, `f?.(`) inside a `setInterval` poll. A polled control line races
 * the protocol, so its receiver may not exist yet; the optional call then drops the line silently.
 * Hand it to code that keeps it until the receiver is there.
 */
export function droppedPollEffects(_file: string, source: string): number[] {
  const code = codeOnly(source);
  const lines = new Set<number>();
  for (const poll of code.matchAll(/\bsetInterval\s*\(/g)) {
    const open = poll.index + poll[0].length - 1;
    for (const call of callText(code, code, open).matchAll(/\?\.\s*(?:[\w$]+\s*)?\(/g)) {
      lines.add(lineAt(source, open + call.index));
    }
  }
  return [...lines];
}

/** `code` without the blocks closed in it: what is left ran, or encloses, the end of `code`. */
function withoutClosedBlocks(code: string): string {
  const rest = code.replace(/\{[^{}]*\}/g, "");
  return rest === code ? code : withoutClosedBlocks(rest);
}

/** Index after the expression that starts at `from`; -1 when `code` ends inside it. */
function expressionEnd(code: string, from: number): number {
  let depth = 0;
  for (let i = from; i < code.length; i++) {
    const char = code[i] ?? "";
    if (depth === 0 && ",;)]}".includes(char)) return i;
    if ("([{".includes(char)) depth++;
    else if (")]}".includes(char)) depth--;
  }
  return -1;
}

/** `code` without the bodies of arrow functions without braces that end in it. */
function withoutClosedArrows(code: string): string {
  let rest = code;
  for (let at = rest.indexOf("=>"); at >= 0; at = rest.indexOf("=>", at + 2)) {
    const end = expressionEnd(rest, at + 2);
    if (end >= 0) rest = rest.slice(0, at + 2) + rest.slice(end);
  }
  return rest;
}

/**
 * R13: a helper runs its caller's `ready` check right after a plain navigation. The check's own
 * timeout then also covers the hydration and the first reads, and runs out on a loaded machine; a
 * helper that waits for the hydration has to come between.
 */
export function earlyReadyChecks(_file: string, source: string): number[] {
  const code = codeOnly(source);
  const lines: number[] = [];
  for (const check of code.matchAll(/\bawait\s+(?:[\w$]+\.)?ready\s*\(/g)) {
    const steps =
      /\.\s*(?:navigate|reload)\s*\(|\b(?:whenHydrated|whenLoaded|openPage|openLoaded|openAnswered)\s*\(/g;
    const reached = withoutClosedArrows(withoutClosedBlocks(code.slice(0, check.index)));
    const last = [...reached.matchAll(steps)].at(-1)?.[0];
    if (last?.startsWith(".") === true) lines.push(lineAt(source, check.index));
  }
  return lines;
}
