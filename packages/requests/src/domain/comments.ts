import type { InlineComment } from "./request.ts";

const LINE_BREAK = /[\n\v\f\r\u0085\u2028\u2029]/;

const onOneLine = (text: string): string =>
  text
    .split(LINE_BREAK)
    .map((part) => part.trim())
    .filter((part) => part !== "")
    .join(" ");

function commentLine({ target, label, text }: InlineComment): string {
  const about = label === undefined ? target : `${label} (${target})`;
  return onOneLine(`${about}: ${text}`);
}

/** One line of an Input per comment, in their order; line breaks of a comment become spaces. */
export const commentLines = (comments: readonly InlineComment[]): readonly string[] =>
  comments.map(commentLine);
