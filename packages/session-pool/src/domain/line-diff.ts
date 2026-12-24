export type DiffLine = { readonly kind: "same" | "removed" | "added"; readonly text: string };

/** Steps of the search for the shortest edit, beyond one per line, after which it is given up. */
const MAX_EXTRA_STEPS = 250_000;

type Lines = ArrayLike<number>;

/** For each edit count, how far into the old lines each diagonal gets; lowest diagonal first. */
type Trace = readonly Int32Array[];

/** Which lines of each side the other side keeps. */
type Kept = { readonly before: Uint8Array; readonly after: Uint8Array };

/** A final newline ends the last line; an empty text has none. */
function linesOf(text: string): string[] {
  const lines = text.split("\n");
  if (lines.at(-1) === "") lines.pop();
  return lines;
}

/** One number per line, the same for equal lines, so comparing two costs the same for any length. */
function numbered(texts: readonly string[], numbers: Map<string, number>): Lines {
  return Int32Array.from(texts, (text) => {
    const number = numbers.get(text) ?? numbers.size;
    numbers.set(text, number);
    return number;
  });
}

/** Whether diagonal `i` is reached by adding a line rather than by removing one. */
const isAdded = (previous: Int32Array, i: number, edits: number): boolean =>
  i === 0 || (i !== edits && (previous[i - 1] ?? 0) < (previous[i] ?? 0));

/** Where diagonal `i` starts after its last edit, before the equal lines that follow. */
const startOf = (previous: Int32Array, i: number, edits: number): number =>
  isAdded(previous, i, edits) ? (previous[i] ?? 0) : (previous[i - 1] ?? 0) + 1;

/** Myers' greedy search; `undefined` when it takes more than `MAX_EXTRA_STEPS`. */
function shortestEdit(before: Lines, after: Lines): Trace | undefined {
  const trace: Int32Array[] = [];
  const maxSteps = MAX_EXTRA_STEPS + before.length + after.length;
  let steps = 0;
  for (let edits = 0; ; edits++) {
    const reached = new Int32Array(edits + 1);
    const previous = trace.at(-1);
    for (let i = 0; i <= edits; i++) {
      const diagonal = 2 * i - edits;
      let x = previous === undefined ? 0 : startOf(previous, i, edits);
      while (
        x < before.length &&
        x - diagonal < after.length &&
        before[x] === after[x - diagonal]
      ) {
        x++;
        steps++;
      }
      reached[i] = x;
      steps++;
      if (x >= before.length && x - diagonal >= after.length) return [...trace, reached];
      if (steps > maxSteps) return undefined;
    }
    trace.push(reached);
  }
}

/** Follows the trace back from the end, marking the lines both sides keep. */
function keptLines(before: Lines, after: Lines, trace: Trace): Kept {
  const kept = { before: new Uint8Array(before.length), after: new Uint8Array(after.length) };
  let x = before.length;
  let y = after.length;
  for (let edits = trace.length - 1; edits >= 0; edits--) {
    const previous = trace[edits - 1];
    const i = (x - y + edits) / 2;
    const start = previous === undefined ? 0 : startOf(previous, i, edits);
    while (x > start) {
      x--;
      y--;
      kept.before[x] = 1;
      kept.after[y] = 1;
    }
    if (previous === undefined) break;
    if (isAdded(previous, i, edits)) y--;
    else x--;
  }
  return kept;
}

/** The lines in order; between two kept ones all removed, then all added. */
function merged(before: readonly string[], after: readonly string[], kept: Kept): DiffLine[] {
  const lines: DiffLine[] = [];
  let y = 0;
  const addUpToKept = () => {
    for (; y < after.length && kept.after[y] !== 1; y++) {
      lines.push({ kind: "added", text: after[y] ?? "" });
    }
  };
  for (const [x, text] of before.entries()) {
    if (kept.before[x] !== 1) {
      lines.push({ kind: "removed", text });
      continue;
    }
    addUpToKept();
    lines.push({ kind: "same", text });
    y++;
  }
  addUpToKept();
  return lines;
}

function middleDiff(before: readonly string[], after: readonly string[]): DiffLine[] {
  const none = { before: new Uint8Array(before.length), after: new Uint8Array(after.length) };
  if (before.length === 0 || after.length === 0) return merged(before, after, none);
  const numbers = new Map<string, number>();
  const [old, now] = [numbered(before, numbers), numbered(after, numbers)];
  const trace = shortestEdit(old, now);
  return merged(before, after, trace === undefined ? none : keptLines(old, now, trace));
}

/**
 * The lines of both texts in order, with the fewest possible `removed` and `added` ones; in each
 * hunk the removed lines come first. Two texts that differ too much, by about 700 changed lines
 * or more, are not compared that closely: their common leading and trailing lines are `same` and
 * everything between is removed, then added.
 */
export function lineDiff(oldText: string | undefined, newText: string): readonly DiffLine[] {
  const before = linesOf(oldText ?? "");
  const after = linesOf(newText);
  const shared = Math.min(before.length, after.length);
  let head = 0;
  while (head < shared && before[head] === after[head]) head++;
  let tail = 0;
  while (tail < shared - head && before.at(-1 - tail) === after.at(-1 - tail)) tail++;
  const same = (texts: readonly string[]) =>
    texts.map((text): DiffLine => ({ kind: "same", text }));
  return [
    ...same(before.slice(0, head)),
    ...middleDiff(before.slice(head, before.length - tail), after.slice(head, after.length - tail)),
    ...same(before.slice(before.length - tail)),
  ];
}
