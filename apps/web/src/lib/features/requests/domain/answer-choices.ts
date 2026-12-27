import { formatChoice } from "./choice.ts";
import type { AnswerMode } from "./types.ts";

/** One radio of the answer form. */
export type AnswerChoice = Readonly<{
  /** An encoded `Choice`. */
  value: string;
  label: string;
  consequence: string;
  recommended: boolean;
  requiresNotes: boolean;
}>;

const extra = (value: string, label: string, requiresNotes: boolean): AnswerChoice => ({
  value,
  label,
  consequence: "",
  recommended: false,
  requiresNotes,
});

/** The options in order, then an own answer and Request changes when the form offers them. */
export const answerChoices = (
  mode: Extract<AnswerMode, { kind: "form" }>,
): readonly AnswerChoice[] => [
  ...mode.options.map(({ id, ...option }) => ({
    ...option,
    value: formatChoice({ kind: "option", id }),
  })),
  ...(mode.ownAnswer ? [extra(formatChoice({ kind: "own" }), "Write my own answer", false)] : []),
  ...(mode.requestChanges
    ? [extra(formatChoice({ kind: "changes" }), "Request changes", true)]
    : []),
];
