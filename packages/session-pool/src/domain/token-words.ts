import type { TextRange } from "./known-secrets.ts";

const WORD_OR_TILDE_RUN = /~{3,}|(?:(?!~{3})[^\s`])+/g;
const NO_WORD = /^(?:>+|~{3,})$/;

/**
 * Where `text` holds a word of a token format. Words are split at whitespace, backticks and runs of
 * three or more tildes; words made only of `>` are left out. A word counts when `scrub` changes it
 * alone, or when `scrub` changes its pair with the word before it, joined by one space, although it
 * changes neither alone.
 */
export function tokenWords(text: string, scrub: (text: string) => string): readonly TextRange[] {
  const changes = (words: string): boolean => scrub(words) !== words;
  const found: TextRange[] = [];
  let previous: { readonly word: string; readonly alone: boolean } | undefined;
  for (const { 0: word, index } of text.matchAll(WORD_OR_TILDE_RUN)) {
    if (NO_WORD.test(word)) continue;
    const alone = changes(word);
    const paired =
      !alone && previous !== undefined && !previous.alone && changes(`${previous.word} ${word}`);
    if (alone || paired) found.push({ start: index, end: index + word.length });
    previous = { word, alone };
  }
  return found;
}
