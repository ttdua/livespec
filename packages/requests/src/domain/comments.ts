import type { InlineComment } from "./request.ts";

const LINE_BREAKS = /\s*[\r\n]+\s*/g;

function commentLine({ target, label, text }: InlineComment): string {
  const about = label === undefined ? target : `${label} (${target})`;
  return `${about}: ${text}`.replaceAll(LINE_BREAKS, " ");
}

/** One line of an Input per comment, in their order; line breaks of a comment become spaces. */
export const commentLines = (comments: readonly InlineComment[]): readonly string[] =>
  comments.map(commentLine);
