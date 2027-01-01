import { extractChips } from "@livespec/references";

/** A text as unchanged, added and removed parts, in reading order. */
export type TextDiff = readonly Readonly<{ kind: "same" | "added" | "removed"; text: string }>[];

/** Cells of the comparison table above which two texts are not compared part by part. */
const MAX_CELLS = 4_000_000;
const WORDS = /\s+|[\p{L}\p{M}\p{N}_]+|[^\s\p{L}\p{M}\p{N}_]/gu;
const LINES = /[^\n]*\n|[^\n]+/g;

/** A run of the two sides that is either equal or differs. */
type Run = Readonly<{ same: string }> | Readonly<{ removed: string; added: string }>;
type Changed = { removed: string; added: string };

/** Words, spaces and punctuation; a reference chip is one token. */
function wordTokens(text: string): readonly string[] {
  const tokens: string[] = [];
  let at = 0;
  for (const { start, end } of extractChips(text)) {
    tokens.push(...(text.slice(at, start).match(WORDS) ?? []), text.slice(start, end));
    at = end;
  }
  tokens.push(...(text.slice(at).match(WORDS) ?? []));
  return tokens;
}

/** The lines of `text`, each with its newline; a newline inside a reference chip ends no line. */
export function textLines(text: string): readonly string[] {
  const lines: string[] = [];
  let line = "";
  let at = 0;
  for (const { start, end } of [...extractChips(text), { start: text.length, end: text.length }]) {
    for (const piece of text.slice(at, start).match(LINES) ?? []) {
      line += piece;
      if (!piece.endsWith("\n")) continue;
      lines.push(line);
      line = "";
    }
    line += text.slice(start, end);
    at = end;
  }
  if (line !== "") lines.push(line);
  return lines;
}

function commonStart(a: readonly string[], b: readonly string[]): number {
  let n = 0;
  while (n < a.length && n < b.length && a[n] === b[n]) n++;
  return n;
}

function commonEnd(a: readonly string[], b: readonly string[], skip: number): number {
  let n = 0;
  while (n < a.length - skip && n < b.length - skip && a.at(-n - 1) === b.at(-n - 1)) n++;
  return n;
}

/** Length of the longest common subsequence of `a` from `i` and `b` from `j`, for every pair. */
function commonLengths(a: readonly string[], b: readonly string[]) {
  const width = b.length + 1;
  const table = new Uint32Array((a.length + 1) * width);
  const at = (i: number, j: number): number => table[i * width + j] ?? 0;
  for (let i = a.length - 1; i >= 0; i--) {
    for (let j = b.length - 1; j >= 0; j--) {
      table[i * width + j] =
        a[i] === b[j] ? at(i + 1, j + 1) + 1 : Math.max(at(i + 1, j), at(i, j + 1));
    }
  }
  return at;
}

/** The runs of two token lists that have no common start or end. */
function compared(a: readonly string[], b: readonly string[]): readonly Run[] {
  if (a.length * b.length > MAX_CELLS) return [{ removed: a.join(""), added: b.join("") }];
  const lengths = commonLengths(a, b);
  const runs: Run[] = [];
  let changed: Changed = { removed: "", added: "" };
  let i = 0;
  let j = 0;
  while (i < a.length || j < b.length) {
    const left = a[i];
    if (left !== undefined && left === b[j]) {
      runs.push(changed, { same: left });
      changed = { removed: "", added: "" };
      i++;
      j++;
    } else if (j >= b.length || (i < a.length && lengths(i + 1, j) >= lengths(i, j + 1))) {
      changed.removed += left;
      i++;
    } else {
      changed.added += b[j];
      j++;
    }
  }
  runs.push(changed);
  return runs;
}

function runsOf(a: readonly string[], b: readonly string[]): readonly Run[] {
  const start = commonStart(a, b);
  const end = commonEnd(a, b, start);
  return [
    { same: a.slice(0, start).join("") },
    ...compared(a.slice(start, a.length - end), b.slice(start, b.length - end)),
    { same: a.slice(a.length - end).join("") },
  ];
}

const isEmpty = (run: Run): boolean =>
  "same" in run ? run.same === "" : run.removed === "" && run.added === "";

const replaces = (run: Run | undefined): boolean =>
  run !== undefined && "removed" in run && run.removed !== "" && run.added !== "";

/** Takes a space that is alone between two replacements into them, so they read as one. */
function withoutLoneSpaces(runs: readonly Run[]): readonly Run[] {
  const kept = runs.filter((run) => !isEmpty(run));
  return kept.map((run, at) =>
    "same" in run && run.same.trim() === "" && replaces(kept[at - 1]) && replaces(kept[at + 1])
      ? { removed: run.same, added: run.same }
      : run,
  );
}

/** Neighbouring differences as one removed part and then one added part. */
function partsOf(runs: readonly Run[]): TextDiff {
  const parts: TextDiff[number][] = [];
  let changed: Changed = { removed: "", added: "" };
  const flush = (): void => {
    if (changed.removed !== "") parts.push({ kind: "removed", text: changed.removed });
    if (changed.added !== "") parts.push({ kind: "added", text: changed.added });
    changed = { removed: "", added: "" };
  };
  for (const run of runs) {
    if (isEmpty(run)) continue;
    if ("same" in run) {
      flush();
      const last = parts.at(-1);
      if (last?.kind === "same")
        parts[parts.length - 1] = { kind: "same", text: last.text + run.same };
      else parts.push({ kind: "same", text: run.same });
    } else {
      changed.removed += run.removed;
      changed.added += run.added;
    }
  }
  flush();
  return parts;
}

/**
 * The difference of two texts by words; a reference chip is never cut. Texts too large to compare
 * are one removed and one added part.
 */
export const diffWords = (before: string, after: string): TextDiff =>
  partsOf(withoutLoneSpaces(runsOf(wordTokens(before), wordTokens(after))));

/** As `diffWords`, comparing whole lines. */
export const diffLines = (before: string, after: string): TextDiff =>
  partsOf(runsOf(textLines(before), textLines(after)));
