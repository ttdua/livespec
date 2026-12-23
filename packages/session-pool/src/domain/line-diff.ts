export type DiffLine = { readonly kind: "same" | "removed" | "added"; readonly text: string };

/** A final newline ends the last line; an empty text has none. */
function linesOf(text: string): string[] {
  const lines = text.split("\n");
  if (lines.at(-1) === "") lines.pop();
  return lines;
}

/** Common leading and trailing lines are `same`; the middle is all removed, then all added. */
export function lineDiff(oldText: string | undefined, newText: string): readonly DiffLine[] {
  const before = linesOf(oldText ?? "");
  const after = linesOf(newText);
  const shared = Math.min(before.length, after.length);
  let head = 0;
  while (head < shared && before[head] === after[head]) head++;
  let tail = 0;
  while (tail < shared - head && before.at(-1 - tail) === after.at(-1 - tail)) tail++;
  const lines = (kind: DiffLine["kind"], texts: readonly string[]) =>
    texts.map((text): DiffLine => ({ kind, text }));
  return [
    ...lines("same", before.slice(0, head)),
    ...lines("removed", before.slice(head, before.length - tail)),
    ...lines("added", after.slice(head, after.length - tail)),
    ...lines("same", before.slice(before.length - tail)),
  ];
}
