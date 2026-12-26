/**
 * Scans for tests that run programs they should not (see `test-determinism.test.ts`): a program the
 * test wrote itself (`writeThenExec`) and `cargo` (`cargoRuns`). The line scans return 1-based line
 * numbers; none reads the file system.
 *
 * Heuristic limits (the scans are lexical). Two paths are the same only as the same token text, so
 * these are not seen: a path written under one name and made executable under another, a write in an
 * inner block that has closed, a mode in a constant, a mode set with `=` or `+X`, a write in another
 * file, a copied executable, a command built from variables, a string split into words and a script
 * path joined from parts. Nor are: a command in a shell string (`["sh", "-c", "cargo metadata"]`,
 * and for `cargo` also `execSync("cargo metadata")`), an argument list in a variable or in an object
 * (`{ cmd: [...] }`), a program handed to a shell (`["sh", path]`), a file made by `openSync` or a
 * stream, a script path inside a longer shell command, `cargo` through a variable in a script, `cargo`
 * started by a literal path in a test (`["/usr/bin/cargo", "metadata"]`) and a quoted option key
 * (`{ "mode": 0o755 }`).
 *
 * A program is read only as the first argument, or the first item of the first argument's list, of a
 * spawn or exec call. A `chmod` or `cargo` command is read as an argument list that is any argument
 * of a call, as the first argument of a spawn or exec call, or as a shell template. A `chmod`
 * command on a folder is reported, because the scan cannot tell it from a file. An argument list is
 * not read when its call name looks like a matcher (`toEqual`, any `to` plus a capital letter) or is
 * not a plain identifier (`fns[0](...)`).
 *
 * Also not seen:
 * - a mode written as an expression whose first number lacks the execute bit (`0o600 | 0o100`; the
 *   scan reads only the first number, so `0o100 | 0o600` is seen);
 * - a write by `appendFile` or `appendFileSync`;
 * - `startsWith` with other white space than a space after `cargo` (`"cargo\tmetadata"`);
 * - a `cargo` command as the only item of a list (`["cargo metadata"]`; `chmod` commands are seen);
 * - a list inside another list (`[["cargo", "metadata"]]`).
 */

import { enclosingOpen } from "./determinism-scan";
import { lineAt, scanSource, type Token } from "./source-tokens";

const EXECUTABLE_BITS = 0o111;
const ADDS_EXECUTE =
  /^(?:\S*\/)?chmod\s+(?:-\S+\s+)*(?:[ugoa]*\+[rwst]*x|[0-7]?(?=[0-7]{3}\b)[0-7]*[1357])/;
const CHMODS = new Set(["chmod", "chmodSync"]);
const RUNNERS = new Set(["spawn", "spawnSync", "execFile", "execFileSync", "exec", "execSync"]);
const MATCHER = /^to[A-Z]/;
const CARGO_COMMAND = "cargo ";
const CARGO_IN_SHELL = /(?:^|[\s;&|(`])(?:[^\s;&|(`]*\/)?["']?cargo["']?\s/m;

/** The tokens `from` up to, not including, `to`: one item of a bracketed list. */
type Item = { readonly from: number; readonly to: number };

type Call = { readonly name: string; readonly at: number; readonly args: readonly Item[] };

const OPENERS = new Set(["(", "[", "{"]);
const CLOSERS = new Set([")", "]", "}"]);
const WRITES = new Set(["writeFile", "writeFileSync", "write"]);

/** How `tokens[k]` changes the bracket depth. */
function nesting(tokens: readonly Token[], k: number): -1 | 0 | 1 {
  const text = tokens[k]?.text ?? "";
  if (OPENERS.has(text)) return 1;
  return CLOSERS.has(text) ? -1 : 0;
}

/** The comma-separated items of the list whose opening bracket is `tokens[open]`. */
function itemsAt(tokens: readonly Token[], open: number): Item[] {
  const items: Item[] = [];
  let depth = 0;
  let from = open + 1;
  let k = from;
  for (; k < tokens.length; k++) {
    depth += nesting(tokens, k);
    if (depth < 0) break;
    if (depth === 0 && tokens[k]?.text === ",") {
      items.push({ from, to: k });
      from = k + 1;
    }
  }
  if (k > from) items.push({ from, to: k });
  return items;
}

/** The calls that write a file, change its mode or start a program. */
function callsIn(tokens: readonly Token[]): Call[] {
  const calls: Call[] = [];
  for (let at = 0; at < tokens.length; at++) {
    const name = tokens[at]?.text ?? "";
    if (!WRITES.has(name) && !CHMODS.has(name) && !RUNNERS.has(name)) continue;
    if (tokens[at + 1]?.text === "(") calls.push({ name, at, args: itemsAt(tokens, at + 1) });
  }
  return calls;
}

function textOf(tokens: readonly Token[], item: Item | undefined): string {
  let text = "";
  for (let k = item?.from ?? 0; k < (item?.to ?? 0); k++) text += tokens[k]?.text ?? "";
  return text;
}

/** The content of a string or template token. */
const valueOf = (token: Token) => token.text.replace(/^["'`]|["'`]$/g, "");

function isExecutableMode(token: Token | undefined): boolean {
  return token?.kind === "num" && (Number(token.text) & EXECUTABLE_BITS) !== 0;
}

function isWrite(tokens: readonly Token[], { name, at }: Call): boolean {
  if (name === "write") return tokens[at - 2]?.text === "Bun";
  return WRITES.has(name);
}

/** Whether the object literal `item` has an executable `mode` of its own, not of a nested value. */
function hasExecutableMode(tokens: readonly Token[], { from, to }: Item): boolean {
  if (tokens[from]?.text !== "{") return false;
  let depth = 0;
  for (let k = from; k < to; k++) {
    depth += nesting(tokens, k);
    if (depth !== 1 || tokens[k]?.text !== "mode" || tokens[k + 1]?.text !== ":") continue;
    if (isExecutableMode(tokens[k + 2])) return true;
  }
  return false;
}

/** Index of the `}` that ends the block holding `tokens[at]`; the token count at the top level. */
function blockEnd(tokens: readonly Token[], at: number): number {
  let depth = 0;
  for (let k = at; k < tokens.length; k++) {
    if (tokens[k]?.text === "{") depth++;
    else if (tokens[k]?.text === "}" && depth-- === 0) return k;
  }
  return tokens.length;
}

/** The program a spawn or exec call starts. */
function programOf(tokens: readonly Token[], { args }: Call): string {
  const [first] = args;
  if (first === undefined || tokens[first.from]?.text !== "[") return textOf(tokens, first);
  return textOf(tokens, itemsAt(tokens, first.from)[0]);
}

/** Whether `chmod` makes a file executable that was written before it or is run after it. */
function makesProgram(tokens: readonly Token[], calls: readonly Call[], chmod: Call): boolean {
  const [target, mode] = chmod.args;
  if (!CHMODS.has(chmod.name) || !isExecutableMode(tokens[mode?.from ?? -1])) return false;
  const path = textOf(tokens, target);
  const written = calls.some(
    (call) =>
      isWrite(tokens, call) &&
      textOf(tokens, call.args[0]) === path &&
      call.at < chmod.at &&
      chmod.at < blockEnd(tokens, call.at),
  );
  return (
    written ||
    calls.some(
      (call) => call.at > chmod.at && RUNNERS.has(call.name) && programOf(tokens, call) === path,
    )
  );
}

/** Index of the nearest bracket of any kind that is still open at `tokens[k]`; -1 if none. */
function innermostOpen(tokens: readonly Token[], k: number): number {
  let depth = 0;
  for (let j = k - 1; j >= 0; j--) {
    depth -= nesting(tokens, j);
    if (depth < 0) return j;
  }
  return -1;
}

/** Whether the `[` at `tokens[open]` starts an array that is itself an argument of a call. */
function isArgumentList(tokens: readonly Token[], open: number): boolean {
  if (tokens[open]?.text !== "[") return false;
  const before = tokens[open - 1]?.text;
  if (before !== "(" && before !== ",") return false;
  const paren = before === "(" ? open - 1 : innermostOpen(tokens, open);
  const callee = tokens[paren - 1];
  return tokens[paren]?.text === "(" && callee?.kind === "ident" && !MATCHER.test(callee.text);
}

/** Whether the string at `tokens[k]` is the whole first argument of a spawn or exec call. */
function isProgramArgument(tokens: readonly Token[], k: number): boolean {
  return (
    tokens[k - 1]?.text === "(" &&
    RUNNERS.has(tokens[k - 2]?.text ?? "") &&
    [",", ")"].includes(tokens[k + 1]?.text ?? "")
  );
}

/** The leading string literals of the list whose `[` is `tokens[open]`. */
function leadingWords(tokens: readonly Token[], open: number): string[] {
  const words: string[] = [];
  for (const { from, to } of itemsAt(tokens, open)) {
    const word = tokens[from];
    if (to !== from + 1 || word?.kind !== "string") break;
    words.push(valueOf(word));
  }
  return words;
}

/** The words of the command whose program is the string at `tokens[k]`; none when it is no program. */
function commandAt(tokens: readonly Token[], k: number, program: string): string[] {
  if (isProgramArgument(tokens, k)) {
    return tokens[k + 2]?.text === "[" ? [program, ...leadingWords(tokens, k + 2)] : [program];
  }
  return isArgumentList(tokens, k - 1) ? leadingWords(tokens, k - 1) : [];
}

/** Whether the string at `tokens[k]` is a `chmod` command that adds an execute bit. */
function addsExecute(tokens: readonly Token[], k: number, token: Token): boolean {
  const value = valueOf(token);
  if (!value.includes("chmod")) return false;
  if (tokens[k - 1]?.text === "$") return ADDS_EXECUTE.test(value);
  return ADDS_EXECUTE.test(commandAt(tokens, k, value).join(" "));
}

/**
 * R3: a test makes a program of its own: a `chmod` to an executable mode of a path it wrote or then
 * runs, a write with an executable `mode`, or a `chmod` command that adds an execute bit.
 */
export function writeThenExec(_file: string, source: string): number[] {
  const { tokens } = scanSource(source);
  const calls = callsIn(tokens);
  const made = calls.filter(
    (call) =>
      (isWrite(tokens, call) && call.args.some((arg) => hasExecutableMode(tokens, arg))) ||
      makesProgram(tokens, calls, call),
  );
  const commands = tokens.filter(
    (token, k) => token.kind === "string" && addsExecute(tokens, k, token),
  );
  const offsets = [...made.flatMap(({ at }) => tokens[at] ?? []), ...commands];
  return [...new Set(offsets.map(({ start }) => lineAt(source, start)))].toSorted((a, b) => a - b);
}

/** Whether a shell script calls `cargo` outside its comments. */
export function callsCargo(shell: string): boolean {
  return CARGO_IN_SHELL.test(shell.replace(/(^|\s)#.*$/gm, "$1"));
}

/** The name of the call whose parentheses hold `tokens[k]`. */
function calleeAround(tokens: readonly Token[], k: number): string | undefined {
  const open = enclosingOpen(tokens, k, "(", ")");
  return open > 0 ? tokens[open - 1]?.text : undefined;
}

function isCargoCommand(tokens: readonly Token[], k: number, value: string): boolean {
  if (value === "cargo") return isProgramArgument(tokens, k) || isArgumentList(tokens, k - 1);
  if (!value.startsWith(CARGO_COMMAND)) return false;
  return tokens[k - 1]?.text === "$" || calleeAround(tokens, k) === "startsWith";
}

/** Whether the script path at `tokens[k]` is run, or handed to a call that can build its path. */
function isUsedScript(tokens: readonly Token[], k: number): boolean {
  if (tokens[k - 1]?.text === "$" || isProgramArgument(tokens, k)) return true;
  if (["join", "resolve", "startsWith"].includes(calleeAround(tokens, k) ?? "")) return true;
  const open = enclosingOpen(tokens, k, "[", "]");
  return (
    isArgumentList(tokens, open) &&
    itemsAt(tokens, open).some(({ from, to }) => from === k && to === k + 1)
  );
}

/**
 * R14: a test runs `cargo`: as the program of an argument list, in a shell command or a command
 * picked by its prefix, or through one of `cargoScripts`, the scripts that call it.
 */
export function cargoRuns(source: string, cargoScripts: readonly string[]): number[] {
  const { tokens } = scanSource(source);
  const runs = tokens.filter((token, k) => {
    if (token.kind !== "string") return false;
    const value = valueOf(token);
    if (isCargoCommand(tokens, k, value)) return true;
    return cargoScripts.some((script) => value.endsWith(script)) && isUsedScript(tokens, k);
  });
  return [...new Set(runs.map(({ start }) => lineAt(source, start)))];
}
