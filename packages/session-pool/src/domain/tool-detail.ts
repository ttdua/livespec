import { OUTPUT_TAIL_BYTES, redactAndTail, type FileDiff } from "@livespec/contracts";
import { lineDiff } from "./line-diff.ts";

const MAX_DIFFS = 20;
const DIFF_SIDE_BYTES = 8192;

/** The content a tool call ended with, as far as it has any. */
export type ToolContent = { readonly diffs?: readonly FileDiff[]; readonly output?: string };

/** What is stored of one tool call, bounded; `cut` marks what lost text. */
export type ToolDetail = {
  readonly diffs: readonly (FileDiff & { readonly cut: boolean })[];
  readonly omittedDiffs: number;
  readonly output?: { readonly text: string; readonly cut: boolean };
};

/** What a page of activity shows of a `ToolDetail`, without its text. */
export type ToolSummary = {
  readonly files: readonly {
    readonly path: string;
    readonly added: number;
    readonly removed: number;
  }[];
  readonly omittedDiffs: number;
  readonly outputBytes: number;
  readonly cut: boolean;
};

const hasContent = (u: ToolContent): boolean =>
  (u.diffs?.length ?? 0) > 0 || (u.output ?? "") !== "";

/**
 * A path inside `cwd` relative to it; any other as it is, also one that reaches inside only after
 * resolving `.`, `..` or an empty segment.
 */
export function pathIn(cwd: string, path: string): string {
  const base = cwd.endsWith("/") ? cwd : `${cwd}/`;
  if (!path.startsWith(base)) return path;
  const inside = path.slice(base.length);
  const plain = inside.split("/").every((part) => part !== "" && part !== "." && part !== "..");
  return plain ? inside : path;
}

/** `pathIn` for a directory known in several forms: relative to the innermost one that holds `path`. */
export function pathInAny(cwds: readonly string[], path: string): string {
  const innermostFirst = cwds.toSorted((a, b) => b.length - a.length);
  return innermostFirst.map((cwd) => pathIn(cwd, path)).find((inside) => inside !== path) ?? path;
}

/** The first `maxBytes` of UTF-8, ending before a character that does not fit. */
function head(text: string, maxBytes: number): string {
  const encoded = new TextEncoder().encode(text);
  if (encoded.length <= maxBytes) return text;
  let end = maxBytes;
  while (end > 0 && ((encoded[end] ?? 0) & 0b11000000) === 0b10000000) end--;
  return new TextDecoder().decode(encoded.slice(0, end));
}

function boundedDiff(d: FileDiff, cwd: string): ToolDetail["diffs"][number] {
  const oldText = d.oldText === undefined ? undefined : head(d.oldText, DIFF_SIDE_BYTES);
  const newText = head(d.newText, DIFF_SIDE_BYTES);
  return {
    path: pathIn(cwd, d.path),
    ...(oldText === undefined ? {} : { oldText }),
    newText,
    cut: oldText !== d.oldText || newText !== d.newText,
  };
}

/** No secrets here: the caller redacts before anything is cut. */
function boundedOutput(output: string): NonNullable<ToolDetail["output"]> {
  const text = redactAndTail(output, [], OUTPUT_TAIL_BYTES);
  return { text, cut: text !== output };
}

export function toolDetail(u: ToolContent, cwd: string): ToolDetail | undefined {
  if (!hasContent(u)) return undefined;
  const diffs = u.diffs ?? [];
  return {
    diffs: diffs.slice(0, MAX_DIFFS).map((d) => boundedDiff(d, cwd)),
    omittedDiffs: Math.max(0, diffs.length - MAX_DIFFS),
    ...(u.output === undefined || u.output === "" ? {} : { output: boundedOutput(u.output) }),
  };
}

function fileSummary(d: FileDiff, cwd: string): ToolSummary["files"][number] {
  const lines = lineDiff(d.oldText, d.newText);
  return {
    path: pathIn(cwd, d.path),
    added: lines.filter((l) => l.kind === "added").length,
    removed: lines.filter((l) => l.kind === "removed").length,
  };
}

/** Line counts and the output size come from the uncut text. */
export function toolSummary(u: ToolContent, cwd: string): ToolSummary | undefined {
  const detail = toolDetail(u, cwd);
  if (detail === undefined) return undefined;
  return {
    files: (u.diffs ?? []).slice(0, MAX_DIFFS).map((d) => fileSummary(d, cwd)),
    omittedDiffs: detail.omittedDiffs,
    outputBytes: new TextEncoder().encode(u.output ?? "").length,
    cut: detail.omittedDiffs > 0 || detail.output?.cut === true || detail.diffs.some((d) => d.cut),
  };
}
