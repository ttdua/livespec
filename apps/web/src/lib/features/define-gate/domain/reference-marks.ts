import { extractChips } from "@livespec/references";
import { plainText, textLines, type TextDiff } from "#lib/features/references/domain.ts";

/** The removed lines that are stored alike and no added line has taken yet. */
type Stored = { readonly reading: string; free: number };

type Removed = Readonly<{
  byStored: ReadonlyMap<string, Stored>;
  /** How many removed lines that read alike are still free. */
  byReading: Map<string, number>;
}>;

const withoutNewline = (line: string): string => line.replace(/\n$/, "");

function removedOf(diffs: readonly TextDiff[]): Removed {
  const byStored = new Map<string, Stored>();
  const byReading = new Map<string, number>();
  for (const { kind, text } of diffs.flat()) {
    if (kind !== "removed") continue;
    for (const line of textLines(text).map(withoutNewline)) {
      const reading = plainText(line);
      const alike = byStored.get(line);
      if (alike === undefined) byStored.set(line, { reading, free: 1 });
      else alike.free += 1;
      byReading.set(reading, (byReading.get(reading) ?? 0) + 1);
    }
  }
  return { byStored, byReading };
}

/** Takes one removed line that reads as `reading`, and says whether one was free. */
function takes(reading: string, { byReading }: Removed): boolean {
  const free = byReading.get(reading) ?? 0;
  if (free > 0) byReading.set(reading, free - 1);
  return free > 0;
}

/** Whether `line` only moved: takes the removed line that is stored as it is. */
function moved(line: string, removed: Removed): boolean {
  const alike = removed.byStored.get(line);
  if (alike === undefined || alike.free === 0) return false;
  alike.free -= 1;
  return takes(alike.reading, removed);
}

/**
 * The added parts, each one stored line, that read as a removed line of any of the diffs but hold
 * another reference. Each removed line pairs with one added line; lines stored alike pair first.
 */
export function changedReferences(diffs: readonly TextDiff[]): ReadonlySet<TextDiff[number]> {
  const removed = removedOf(diffs);
  const rewritten = diffs
    .flat()
    .filter((part) => part.kind === "added" && !moved(withoutNewline(part.text), removed));
  return new Set(
    rewritten.filter((part) => {
      const line = withoutNewline(part.text);
      return extractChips(line).length > 0 && takes(plainText(line), removed);
    }),
  );
}
