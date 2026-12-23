/**
 * `bun lint` JS plugin with the repository's own rules.
 *
 * - `livespec/await-async-expect`: the built-in `jest/valid-expect` only recognises
 *   `jest`/`vitest` imports, and `await-thenable` cannot judge `.rejects`/`.resolves`
 *   because bun-types declare their matchers as returning `void`.
 * - `livespec/approved-exceptions`: production code may suppress a check
 *   (`oxlint-disable*`, `eslint-disable*`, `@ts-expect-error`, `@ts-ignore`,
 *   `@ts-nocheck`) only where `lint/exceptions.json` records the owner's approval.
 * - `livespec/no-test-code-in-src`: a production `src/` folder holds no test code: no test-like
 *   file or folder name, and no `bun:test` import.
 */

import { readFileSync } from "node:fs";
import { matchesGlob, relative, resolve } from "node:path";

type Node = { readonly type: string; readonly parent?: Node } & Readonly<Record<string, unknown>>;
type Location = {
  readonly start: { readonly line: number; readonly column: number };
  readonly end: { readonly line: number; readonly column: number };
};
type Comment = { readonly type: string; readonly value: string; readonly loc: Location };
type Context = {
  readonly cwd: string;
  readonly filename: string;
  readonly settings: Readonly<Record<string, unknown>>;
  readonly sourceCode: { readonly lines: readonly string[]; getAllComments(): readonly Comment[] };
  report(descriptor: { node: Node; message: string } | { loc: Location; message: string }): void;
};

const isRecord = (value: unknown): value is Readonly<Record<string, unknown>> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const isStringList = (value: unknown): value is readonly string[] =>
  Array.isArray(value) && value.every((item) => typeof item === "string");

// ---- livespec/await-async-expect -------------------------------------------------

const ASYNC_MODIFIERS: ReadonlySet<string> = new Set(["rejects", "resolves"]);
/** Parents through which a pending assertion is still handled by the enclosing expression. */
const HANDLED_BY: ReadonlySet<string> = new Set([
  "AwaitExpression",
  "ReturnStatement",
  "ArrowFunctionExpression",
  "VariableDeclarator",
  "AssignmentExpression",
  "ArrayExpression",
  "CallExpression",
]);

const isNode = (value: unknown): value is Node =>
  typeof value === "object" && value !== null && "type" in value;

const child = (node: Node, key: string): Node | undefined => {
  const value = node[key];
  return isNode(value) ? value : undefined;
};

const propertyName = (member: Node): string | undefined => {
  const property = child(member, "property");
  return property?.type === "Identifier" && typeof property["name"] === "string"
    ? property["name"]
    : undefined;
};

/** True when `call` is `expect(…)…(.rejects|.resolves)….matcher(…)`. */
function isAsyncAssertion(call: Node): boolean {
  let current = child(call, "callee");
  let modified = false;
  while (current?.type === "MemberExpression") {
    const name = propertyName(current);
    if (name !== undefined && ASYNC_MODIFIERS.has(name)) modified = true;
    current = child(current, "object");
    if (current?.type === "CallExpression") {
      const callee = child(current, "callee");
      if (callee?.type === "Identifier" && callee["name"] === "expect") return modified;
      current = callee;
    }
  }
  return false;
}

/** The outermost expression of the matcher call chain that `call` ends. */
function chainTop(call: Node): Node {
  let node = call;
  while (node.parent?.type === "ChainExpression") node = node.parent;
  return node;
}

const awaitAsyncExpect = {
  create(context: Context) {
    return {
      CallExpression(node: Node) {
        if (!isAsyncAssertion(node)) return;
        const parent = chainTop(node).parent;
        if (parent !== undefined && HANDLED_BY.has(parent.type)) return;
        context.report({
          node,
          message:
            "Async assertion (.rejects/.resolves) must be awaited or returned; otherwise its failure is lost.",
        });
      },
    };
  },
};

// ---- livespec/approved-exceptions --------------------------------------------------

/** A suppression comment and the rules it names (empty: every rule). */
type Suppression = { readonly line: number; readonly rules: readonly string[] };

const DISABLE = /^\s*(?:oxlint|eslint)-disable(?:-next-line|-line)?(?=\s|$)/;
const TS_DIRECTIVE = /^\s*@ts-(expect-error|ignore|nocheck)\b/;

/** The suppression a comment holds, if any. Rule names are compared without the plugin prefix. */
export function suppressionOf(comment: Comment): Suppression | undefined {
  const line = comment.loc.start.line;
  const ts = TS_DIRECTIVE.exec(comment.value);
  if (ts !== null) return { line, rules: [`@ts-${ts[1] ?? ""}`] };
  const disable = DISABLE.exec(comment.value);
  if (disable === null) return undefined;
  // `<directive> rule-a, rule-b -- reason`: the rule list ends at ` -- `.
  const [list = ""] = comment.value.slice(disable[0].length).split(" -- ");
  const names = list
    .split(",")
    .map((name) => name.trim())
    .filter((name) => name !== "");
  return {
    line,
    rules: names.map((name) =>
      name.replace(/^(eslint|typescript|unicorn|oxc|import|promise)\//, ""),
    ),
  };
}

/**
 * One approved exception: in `file`, a suppression of exactly `rules` directly above
 * the line whose trimmed text is `code`. Keyed by code, not by line number, so an
 * edit elsewhere in the file keeps the approval while a change to the line drops it.
 */
type Exception = {
  readonly file: string;
  readonly rules: readonly string[];
  readonly code: string;
};

const REQUIRED_TEXT = ["file", "code", "reason", "approvedBy"] as const;

export function readExceptions(path: string): readonly Exception[] {
  const raw: unknown = JSON.parse(readFileSync(path, "utf8"));
  if (!Array.isArray(raw)) throw new Error(`${path}: expected an array of exceptions`);
  return raw.map((entry: unknown, index): Exception => {
    const where = `${path}[${String(index)}]`;
    if (!isRecord(entry) || !isStringList(entry["rules"]) || entry["rules"].length === 0) {
      throw new Error(`${where}: expected { file, rules, code, reason, approvedBy }`);
    }
    const text = new Map<string, string>();
    for (const field of REQUIRED_TEXT) {
      const value = entry[field];
      if (typeof value !== "string" || value.trim() === "") {
        throw new Error(`${where}: "${field}" is required`);
      }
      text.set(field, value);
    }
    return { file: text.get("file") ?? "", code: text.get("code") ?? "", rules: entry["rules"] };
  });
}

type ExceptionSettings = { readonly exceptions: string; readonly testFiles: readonly string[] };

function settingsOf(context: Context): ExceptionSettings {
  const livespec = context.settings["livespec"];
  if (!isRecord(livespec)) throw new Error("livespec/approved-exceptions needs settings.livespec");
  const { exceptions, testFiles } = livespec;
  if (typeof exceptions !== "string" || !isStringList(testFiles)) {
    throw new Error("settings.livespec needs { exceptions: string, testFiles: string[] }");
  }
  return { exceptions, testFiles };
}

/** True when `file` is test code, which may suppress checks without approval. */
export const isTestFile = (file: string, testFiles: readonly string[]): boolean =>
  testFiles.some((glob) => matchesGlob(file, glob));

const cache = new Map<string, readonly Exception[]>();

function exceptionsAt(path: string): readonly Exception[] {
  const known = cache.get(path);
  if (known !== undefined) return known;
  const read = readExceptions(path);
  cache.set(path, read);
  return read;
}

const sameRules = (a: readonly string[], b: readonly string[]): boolean =>
  a.length === b.length && a.every((rule) => b.includes(rule));

/** The code a suppression covers: the comment's own line for `-line`, else the next line. */
export function coveredCode(lines: readonly string[], comment: Comment): string {
  const own = lines[comment.loc.start.line - 1] ?? "";
  const before = own.slice(0, comment.loc.start.column).trim();
  return before === "" ? (lines[comment.loc.end.line] ?? "").trim() : before;
}

const approvedExceptions = {
  create(context: Context) {
    const settings = settingsOf(context);
    const file = relative(context.cwd, context.filename);
    if (isTestFile(file, settings.testFiles)) return {};
    const approved = exceptionsAt(resolve(context.cwd, settings.exceptions)).filter(
      (exception) => exception.file === file,
    );
    return {
      Program() {
        const lines = context.sourceCode.lines;
        for (const comment of context.sourceCode.getAllComments()) {
          const suppression = suppressionOf(comment);
          if (suppression === undefined) continue;
          const code = coveredCode(lines, comment);
          const ok = approved.some(
            (exception) => exception.code === code && sameRules(exception.rules, suppression.rules),
          );
          if (ok) continue;
          const named =
            suppression.rules.length === 0 ? "every rule" : suppression.rules.join(", ");
          context.report({
            loc: comment.loc,
            message: `Suppresses ${named} in production code without an approved exception in ${settings.exceptions}.`,
          });
        }
      },
    };
  },
};

// ---- livespec/no-test-code-in-src --------------------------------------------------

/** Test-like file names and folders; a production file whose path matches holds test code. */
const TEST_NAME =
  /\.(?:test|spec|fake)(?:\.(?:svelte|d))?\.[cm]?[jt]sx?$|\/(?:test|tests|testing|fakes|test-support)\/|\/(?:testing|test-support|testkit|fake)(?:\.(?:svelte|d))?\.[cm]?[jt]sx?$|-test-kit(?:\.(?:svelte|d))?\.[cm]?[jt]sx?$/;
const PRODUCTION_SRC = /^(packages|apps)\/([^/]+)\/src\/(.*)$/;
/** Packages whose test folder is not `packages/<name>/tests/`. */
const TEST_FOLDER_OVERRIDES: Readonly<Record<string, string>> = {
  "packages/adapter-bun": "packages/adapter-bun/test/",
};
const BUN_TEST = "bun:test";

/** Where a production file's test code belongs; undefined outside `<kind>/<name>/src/`. */
function testFolderOf(file: string): string | undefined {
  const match = PRODUCTION_SRC.exec(file);
  if (match === null) return undefined;
  const [, kind = "", name = ""] = match;
  if (kind === "apps") return `tests/${name}/`;
  return TEST_FOLDER_OVERRIDES[`packages/${name}`] ?? `packages/${name}/tests/`;
}

/** Test-like names are judged inside `src/` only, so a package called `test` is not flagged. */
const isTestNamed = (file: string): boolean => {
  const match = PRODUCTION_SRC.exec(file);
  return match !== null && TEST_NAME.test(`/${match[3] ?? ""}`);
};

const noTestCodeInSrc = {
  create(context: Context) {
    const file = relative(context.cwd, context.filename);
    const folder = testFolderOf(file);
    if (folder === undefined) return {};
    const refuseBunTest = (node: Node): void => {
      if (child(node, "source")?.["value"] === BUN_TEST) {
        context.report({
          node,
          message: `bun:test in production code; move the test to ${folder}.`,
        });
      }
    };
    return {
      Program(node: Node) {
        if (!isTestNamed(file)) return;
        context.report({
          node,
          message: `Test code in a production folder; move it to ${folder}.`,
        });
      },
      ImportDeclaration: refuseBunTest,
      ExportAllDeclaration: refuseBunTest,
      ExportNamedDeclaration: refuseBunTest,
      ImportExpression: refuseBunTest,
    };
  },
};

export default {
  meta: { name: "livespec" },
  rules: {
    "await-async-expect": awaitAsyncExpect,
    "approved-exceptions": approvedExceptions,
    "no-test-code-in-src": noTestCodeInSrc,
  },
};
