/**
 * Pure scans for the agent-first rule (see `native-actions.test.ts`); none reads the file system.
 *
 * Heuristic limits (the scan is lexical, not a type-aware analysis):
 * - A call is found by its member name: `x.tap(` counts whatever `x` is, so a method of another
 *   object with a counted name needs an entry too.
 * - `x["tap"](`, a method taken as a value (`const tap = x.tap`) and a destructured method are not
 *   seen; nor is a destructured `const { assert } = agent` by `judgedAgentCalls`.
 * - `navigateInApp(` counts like a native call, since it clicks inside the page for its caller. A
 *   renamed import of it is not seen.
 * - Calls written inside `evaluate(...)` run in the page; only the `evaluate` itself counts.
 * - `clear` is not counted on a receiver named `storage` or `…tracker`, or declared in the same file
 *   from `trackRequests(` or `trackRemote(`.
 */
import * as v from "valibot";
import { codeOnly, lineAt } from "./source-tokens";

const entrySchema = v.strictObject({
  file: v.pipe(v.string(), v.nonEmpty()),
  line: v.pipe(v.string(), v.nonEmpty()),
  count: v.pipe(v.number(), v.integer(), v.minValue(1)),
  test: v.pipe(v.string(), v.trim(), v.nonEmpty()),
  kind: v.picklist(["not-replayable", "not-expressible", "not-an-action"]),
  reason: v.pipe(v.string(), v.trim(), v.nonEmpty()),
});

/** One reviewed native call of `native-actions.json`. */
export type NativeAction = v.InferOutput<typeof entrySchema>;

const entryName = (entry: unknown): string => {
  const { file, line } = Object(entry) as { file?: unknown; line?: unknown };
  return `${String(file)}: ${String(line)}`;
};

/**
 * The entries of the native action list. Throws an error that names each entry which does not
 * match the schema or repeats the file and line of an earlier one.
 */
export function parseNativeActions(raw: unknown): NativeAction[] {
  const seen = new Set<string>();
  const problems: string[] = [];
  const entries = v.parse(v.array(v.unknown()), raw).flatMap((item) => {
    const name = entryName(item);
    const result = v.safeParse(entrySchema, item);
    if (!result.success) problems.push(`${name}: ${v.summarize(result.issues)}`);
    else if (seen.has(name)) problems.push(`${name}: listed twice, raise its count instead`);
    seen.add(name);
    return result.success ? [result.output] : [];
  });
  if (problems.length > 0) throw new Error(problems.join("\n"));
  return entries;
}

const ACTIONS = new Set(
  (
    "tap click dblclick doubleTap secondaryTap longPress fill clear press pressSequentially " +
    "check uncheck selectOption focus blur hover dragTo setInputFiles swipe scrollTo " +
    "scrollIntoView scrollUntilVisible tapAt doubleTapAt back forward evaluate"
  ).split(" "),
);
const INPUT_DEVICES = new Set(["keyboard", "mouse"]);
const PLAYWRIGHT_SUPPORT = new Set(
  ["fixture", "chat", "loaded-page", "notification-stub", "quiet", "request-count", "port"].map(
    (name) => `tests/e2e/support/${name}.ts`,
  ),
);
const MEMBER_NAME = /(?:([\w$]+)\s*\??)?\.\s*([\w$]+)(?=\s*[<(])/g;
const HELPER_CALL = /(?<![\w$])(?<!\bfunction\s+)navigateInApp(?![\w$])/g;
const TRACKER = /\b(?:const|let)\s+([\w$]+)\s*=\s*await\s+[\w$.]*\btrack(?:Requests|Remote)\s*\(/g;

/** Offset after the `)` that closes the `(` at `open`; the end of the text when unbalanced. */
function closingParen(code: string, open: number): number {
  let depth = 0;
  for (let i = open; i < code.length; i++) {
    if (code[i] === "(") depth++;
    else if (code[i] === ")" && --depth === 0) return i + 1;
  }
  return code.length;
}

/** Offset after the `>` that closes the `<` at `open`; `undefined` when unbalanced. */
function closingAngle(code: string, open: number): number | undefined {
  let depth = 0;
  for (let i = open; i < code.length; i++) {
    if (code[i] === "<") depth++;
    else if (code[i] === ">" && code[i - 1] !== "=" && --depth === 0) return i + 1;
    else if (/^(?:&&|\|\|)/.test(code.slice(i, i + 2))) return undefined;
  }
  return undefined;
}

/** Offset of the `(` of a call whose name ends at `from`, generics skipped; else `undefined`. */
function callParen(code: string, from: number): number | undefined {
  const skipSpace = (at: number) => at + (/^\s*/.exec(code.slice(at))?.[0].length ?? 0);
  let at = skipSpace(from);
  if (code[at] === "<") {
    const end = closingAngle(code, at);
    if (end === undefined) return undefined;
    at = skipSpace(end);
  }
  return code[at] === "(" ? at : undefined;
}

/**
 * The files of `files` whose native calls must be listed: all but the old Playwright specs and
 * their support files, named one by one so that a new file is never left out.
 */
export function guardedFiles(files: readonly string[]): string[] {
  return files.filter((file) => !file.endsWith(".e2e.ts") && !PLAYWRIGHT_SUPPORT.has(file));
}

/** The 1-based line of each native call in `source`, one item per call. */
export function nativeCalls(_file: string, source: string): number[] {
  const code = codeOnly(source);
  const trackers = new Set([...code.matchAll(TRACKER)].map((m) => m[1]));
  const keepsHistory = (receiver: string) =>
    receiver === "storage" || /tracker$/i.test(receiver) || trackers.has(receiver);
  const calls: { at: number; open: number; name: string }[] = [];
  for (const member of code.matchAll(MEMBER_NAME)) {
    const [text, receiver = "", name = ""] = member;
    if (!ACTIONS.has(name) && !INPUT_DEVICES.has(receiver)) continue;
    if (name === "clear" && keepsHistory(receiver)) continue;
    const open = callParen(code, member.index + text.length);
    if (open !== undefined) calls.push({ at: member.index + text.lastIndexOf(name), open, name });
  }
  for (const helper of code.matchAll(HELPER_CALL)) {
    const open = callParen(code, helper.index + helper[0].length);
    if (open !== undefined) calls.push({ at: helper.index, open, name: helper[0] });
  }
  const lines: number[] = [];
  let pageCodeEnd = 0;
  for (const call of calls.toSorted((a, b) => a.at - b.at)) {
    if (call.at < pageCodeEnd) continue;
    lines.push(lineAt(source, call.at));
    if (call.name === "evaluate") pageCodeEnd = closingParen(code, call.open);
  }
  return lines;
}

/** The 1-based line of each `agent.assert`, `agent.waitFor` and `agent.extract` call. */
export function judgedAgentCalls(_file: string, source: string): number[] {
  const code = codeOnly(source);
  return [...code.matchAll(/\bagent\s*\??\.\s*(?:assert|waitFor|extract)\b/g)].map((m) =>
    lineAt(source, m.index),
  );
}
