import { splitWords } from "./words.ts";

const cell = (row: readonly number[], j: number): number => row[j] ?? 0;

/** True when the optimal string alignment distance between `a` and `b` is at most 1. */
function withinOneEdit(a: string, b: string): boolean {
  if (Math.abs(a.length - b.length) > 1) return false;
  const rows: number[][] = [Array.from({ length: b.length + 1 }, (_, j) => j)];
  for (let i = 1; i <= a.length; i++) {
    const prev = rows[i - 1] ?? [];
    const row: number[] = [i];
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      let v = Math.min(cell(prev, j) + 1, cell(row, j - 1) + 1, cell(prev, j - 1) + cost);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) {
        v = Math.min(v, cell(rows[i - 2] ?? [], j - 2) + 1);
      }
      row.push(v);
    }
    rows.push(row);
  }
  return cell(rows[a.length] ?? [], b.length) <= 1;
}

function wordMatches(word: string, titleWords: readonly string[]): boolean {
  return titleWords.some((t) => t.startsWith(word) || (word.length >= 3 && withinOneEdit(word, t)));
}

export function fuzzyTitleMatch(words: readonly string[], title: string): boolean {
  if (words.length === 0) return false;
  const titleWords = splitWords(title.toLowerCase());
  return words.every((w) => wordMatches(w, titleWords));
}
