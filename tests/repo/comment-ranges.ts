/** Finds the comments of a source file by the language of its file type. */

import { createRequire } from "node:module";
import { resolve } from "node:path";
import { ROOT } from "./helpers.ts";
import { scanSource } from "./source-tokens.ts";

export type Range = { readonly start: number; readonly end: number };

type SvelteRoot = { readonly comments: readonly Range[] };

type SvelteCompiler = {
  readonly parse: (source: string, options: { readonly modern: true }) => SvelteRoot;
};

const svelte = createRequire(resolve(ROOT, "apps/web/package.json"))(
  "svelte/compiler",
) as SvelteCompiler;

/** Node types of the Svelte AST that are markup and style comments. */
const SVELTE_COMMENT_NODES = new Set<unknown>(["Comment", "CSSComment"]);

/** A comment opener, raw string, string or char literal. A lifetime and `r#name` match none. */
const RUST_NON_CODE =
  /\/\/.*|\/\*|(?<!\w)[bc]?r(#*)"[\s\S]*?"\1|"(?:\\[\s\S]|[^"\\])*"|'(?:\\(?:u\{[^}\n]*\}|.)[^'\n]*|[^\\'\n])'/gu;

function isRange(value: unknown): value is Range {
  return (
    typeof value === "object" &&
    value !== null &&
    "start" in value &&
    "end" in value &&
    typeof value.start === "number" &&
    typeof value.end === "number"
  );
}

function collectCommentNodes(node: unknown, found: Range[]): void {
  if (typeof node !== "object" || node === null) return;
  if ("type" in node && SVELTE_COMMENT_NODES.has(node.type) && isRange(node)) found.push(node);
  else for (const child of Object.values(node)) collectCommentNodes(child, found);
}

/** The compiler drops a byte order mark, so its offsets are shifted back onto `source`. */
function svelteComments(path: string, source: string): Range[] {
  const shift = source.startsWith("\uFEFF") ? 1 : 0;
  let root: SvelteRoot;
  try {
    root = svelte.parse(source, { modern: true });
  } catch (error) {
    throw new Error(`${path} does not parse`, { cause: error });
  }
  const found: Range[] = [...root.comments];
  collectCommentNodes(root, found);
  return found.map(({ start, end }) => ({ start: start + shift, end: end + shift }));
}

/** The offset past the block comment opened at `start`; Rust block comments nest. */
function rustBlockCommentEnd(source: string, start: number): number {
  const delimiter = /\/\*|\*\//g;
  delimiter.lastIndex = start;
  let depth = 0;
  for (let match = delimiter.exec(source); match !== null; match = delimiter.exec(source)) {
    depth += match[0] === "/*" ? 1 : -1;
    if (depth === 0) return delimiter.lastIndex;
  }
  return source.length;
}

function rustComments(source: string): Range[] {
  const token = new RegExp(RUST_NON_CODE);
  const found: Range[] = [];
  for (let match = token.exec(source); match !== null; match = token.exec(source)) {
    if (match[0] === "/*") token.lastIndex = rustBlockCommentEnd(source, match.index);
    if (match[0].startsWith("/")) found.push({ start: match.index, end: token.lastIndex });
  }
  return found;
}

/**
 * The comment ranges of `source`, read as Svelte, Rust or TypeScript by the extension of `path`.
 * Throws when a Svelte component does not parse.
 */
export function commentRanges(path: string, source: string): readonly Range[] {
  if (path.endsWith(".svelte")) return svelteComments(path, source);
  if (path.endsWith(".rs")) return rustComments(source);
  return scanSource(source).comments;
}
