/**
 * Scans for tests that run programs they should not (see `test-determinism.test.ts`): a program the
 * test wrote itself (`writeThenExec`) and `cargo` (`cargoRuns`). The line scans return 1-based line
 * numbers; none reads the file system.
 *
 * Heuristic limits (the scans are lexical). Two paths are the same only as the same token text, so
 * these are not seen: a path written under one name and made executable under another, a write in an
 * inner block that has closed, a mode in a constant, a mode set with `=` or `+X`, a write in another
 * file, a copied executable, a command built from variables, a string split into words and a script
 * path joined from parts. A program is read only as the first argument, or the first item of the
 * argument list, of a spawn or exec call, and a `chmod` command only as an argument list or a shell
 * template.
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

type Call = {
  readonly name: string;
  readonly at: number;
  readonly args: readonly (readonly Token[])[];
};

/** The comma-separated items of the list whose opening bracket is `tokens[open]`. */
function itemsAt(tokens: readonly Token[], open: number): Token[][] {
  const items: Token[][] = [[]];
  let depth = 0;
  for (const token of tokens.slice(open + 1)) {
    if (["(", "[", "{"].includes(token.text)) depth++;
    else if ([")", "]", "}"].includes(token.text) && depth-- === 0) break;
    if (token.text === "," && depth === 0) items.push([]);
    else items.at(-1)?.push(token);
  }
  return items.filter((item) => item.length > 0);
}

function callsIn(tokens: readonly Token[]): Call[] {
  return tokens.flatMap((token, at) =>
    token.kind === "ident" && tokens[at + 1]?.text === "("
      ? [{ name: token.text, at, args: itemsAt(tokens, at + 1) }]
      : [],
  );
}

const textOf = (tokens: readonly Token[] | undefined) =>
  (tokens ?? []).map((token) => token.text).join("");

/** The content of a string or template token. */
const valueOf = (token: Token) => token.text.replace(/^["'`]|["'`]$/g, "");

function isExecutableMode(token: Token | undefined): boolean {
  return token?.kind === "num" && (Number(token.text) & EXECUTABLE_BITS) !== 0;
}

function isWrite(tokens: readonly Token[], { name, at }: Call): boolean {
  if (name === "writeFile" || name === "writeFileSync") return true;
  return name === "write" && tokens[at - 2]?.text === "Bun";
}

function writesExecutableMode({ args }: Call): boolean {
  return args
    .flat()
    .some(
      (token, k, all) =>
        token.text === "mode" && all[k + 1]?.text === ":" && isExecutableMode(all[k + 2]),
    );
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
function programOf({ args }: Call): string {
  const first = args[0] ?? [];
  return textOf(first[0]?.text === "[" ? itemsAt(first, 0)[0] : first);
}

/** Whether `chmod` makes a file executable that was written before it or is run after it. */
function makesProgram(tokens: readonly Token[], calls: readonly Call[], chmod: Call): boolean {
  if (!CHMODS.has(chmod.name) || !isExecutableMode(chmod.args[1]?.[0])) return false;
  const path = textOf(chmod.args[0]);
  const written = calls.some(
    (call) =>
      isWrite(tokens, call) &&
      textOf(call.args[0]) === path &&
      call.at < chmod.at &&
      chmod.at < blockEnd(tokens, call.at),
  );
  return (
    written ||
    calls.some((call) => call.at > chmod.at && RUNNERS.has(call.name) && programOf(call) === path)
  );
}

/** Index of the `[` of the argument list that holds `tokens[k]`: an array that is a call's first argument. */
function argumentList(tokens: readonly Token[], k: number): number {
  const open = enclosingOpen(tokens, k, "[", "]");
  const callee = tokens[open - 2];
  const isFirstArgument = tokens[open - 1]?.text === "(" && callee?.kind === "ident";
  return isFirstArgument && !MATCHER.test(callee.text) ? open : -1;
}

function opensArgumentList(tokens: readonly Token[], k: number): boolean {
  return k > 0 && argumentList(tokens, k) === k - 1;
}

/** Whether the string at `tokens[k]` is a `chmod` command that adds an execute bit. */
function addsExecute(tokens: readonly Token[], k: number, token: Token): boolean {
  if (tokens[k - 1]?.text === "$") return ADDS_EXECUTE.test(valueOf(token));
  if (!opensArgumentList(tokens, k)) return false;
  const words: string[] = [];
  for (const item of itemsAt(tokens, k - 1)) {
    const [word] = item;
    if (item.length !== 1 || word?.kind !== "string") break;
    words.push(valueOf(word));
  }
  return ADDS_EXECUTE.test(words.join(" "));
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
      (isWrite(tokens, call) && writesExecutableMode(call)) || makesProgram(tokens, calls, call),
  );
  const commands = tokens.filter(
    (token, k) => token.kind === "string" && addsExecute(tokens, k, token),
  );
  const offsets = [...made.flatMap(({ at }) => tokens[at] ?? []), ...commands];
  return [...new Set(offsets.map(({ start }) => lineAt(source, start)))].toSorted((a, b) => a - b);
}

/** Whether a shell script calls `cargo` outside its comments. */
export function callsCargo(shell: string): boolean {
  return /(?:^|[\s;&|(`])cargo\s/m.test(shell.replace(/(^|\s)#.*$/gm, "$1"));
}

/** The name of the call whose parentheses hold `tokens[k]`. */
function calleeAround(tokens: readonly Token[], k: number): string | undefined {
  const open = enclosingOpen(tokens, k, "(", ")");
  return open > 0 ? tokens[open - 1]?.text : undefined;
}

function isCargoCommand(tokens: readonly Token[], k: number, value: string): boolean {
  if (value === "cargo") return opensArgumentList(tokens, k);
  if (!value.startsWith(CARGO_COMMAND)) return false;
  return tokens[k - 1]?.text === "$" || calleeAround(tokens, k) === "startsWith";
}

/** Whether the script path at `tokens[k]` is handed to a call that can run it or build its path. */
function isUsedScript(tokens: readonly Token[], k: number): boolean {
  if (tokens[k - 1]?.text === "$") return true;
  if (["join", "resolve", "startsWith"].includes(calleeAround(tokens, k) ?? "")) return true;
  const open = argumentList(tokens, k);
  return (
    open >= 0 && itemsAt(tokens, open).some((item) => item.length === 1 && item[0] === tokens[k])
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
