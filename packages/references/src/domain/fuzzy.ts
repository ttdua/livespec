import { splitWords } from "./words.ts";

/** True when the optimal string alignment distance between `a` and `b` is at most 1. */
function withinOneEdit(a: string, b: string): boolean {
  if (Math.abs(a.length - b.length) > 1) return false;
  const d: number[][] = [];
  for (let i = 0; i <= a.length; i++) {
    d[i] = [i];
    for (let j = 1; j <= b.length; j++) {
      if (i === 0) {
        (d[0] as number[])[j] = j;
        continue;
      }
      const row = d[i] as number[];
      const prev = d[i - 1] as number[];
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      let v = Math.min(
        (prev[j] as number) + 1,
        (row[j - 1] as number) + 1,
        (prev[j - 1] as number) + cost,
      );
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) {
        v = Math.min(v, ((d[i - 2] as number[])[j - 2] as number) + 1);
      }
      row[j] = v;
    }
  }
  return ((d[a.length] as number[])[b.length] as number) <= 1;
}

function wordMatches(word: string, titleWords: readonly string[]): boolean {
  return titleWords.some((t) => t.startsWith(word) || (word.length >= 3 && withinOneEdit(word, t)));
}

export function fuzzyTitleMatch(words: readonly string[], title: string): boolean {
  if (words.length === 0) return false;
  const titleWords = splitWords(title.toLowerCase());
  return words.every((w) => wordMatches(w, titleWords));
}
