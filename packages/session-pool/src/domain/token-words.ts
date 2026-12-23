import type { TextRange } from "./known-secrets.ts";

const WORD = /[^\s`~]+/g;
const QUOTE_MARKS = /^>+$/;

/**
 * Where `text` holds a word of a token format, words being split at whitespace, backticks and
 * tildes and words made only of `>` being left out: a word that `scrub` changes alone, or one whose pair with the word before it, joined by
 * one space, `scrub` changes although it changes neither alone.
 */
export function tokenWords(text: string, scrub: (text: string) => string): readonly TextRange[] {
  const changes = (words: string): boolean => scrub(words) !== words;
  const found: TextRange[] = [];
  let previous: { readonly word: string; readonly alone: boolean } | undefined;
  for (const { 0: word, index } of text.matchAll(WORD)) {
    if (QUOTE_MARKS.test(word)) continue;
    const alone = changes(word);
    const paired =
      !alone && previous !== undefined && !previous.alone && changes(`${previous.word} ${word}`);
    if (alone || paired) found.push({ start: index, end: index + word.length });
    previous = { word, alone };
  }
  return found;
}
