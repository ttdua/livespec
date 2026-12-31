import { proposedTarget } from "./proposal.ts";
import type { Brief } from "./shaping.ts";

/** An inline comment of an approval. */
export type ApprovalComment = Readonly<{ target: string; text: string; label?: string }>;

export type ApprovalWords = Readonly<{
  /** For every created and every amended change. */
  everyChange: readonly string[];
  /** For the proposed change at the same index: `everyChange`, then the comments about it. */
  byIndex: readonly (readonly string[])[];
}>;

const commentNote = ({ text }: ApprovalComment): string => `Comment: ${text}`;

/**
 * The context notes the notes and comments of an approval become. `brief` is the submitted one:
 * a comment is about a proposed change when its target names the base name there, and any other
 * comment counts as notes. Blank notes and comments give nothing.
 */
export function approvalWords(
  brief: Brief,
  notes: string,
  comments: readonly ApprovalComment[],
): ApprovalWords {
  const written = comments.filter((c) => c.text.trim() !== "");
  const targets = brief.changes.map((c) => proposedTarget(c.base));
  const everyChange = [
    ...(notes.trim() === "" ? [] : [notes]),
    ...written.filter((c) => !targets.includes(c.target)).map(commentNote),
  ];
  const byIndex = targets.map((target) => [
    ...everyChange,
    ...written.filter((c) => c.target === target).map(commentNote),
  ]);
  return { everyChange, byIndex };
}
