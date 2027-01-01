import type { CommentView, EarlierRound } from "./types.ts";

/** A target names an item for the program and is never shown. */
export const commentLabel = ({ label }: Pick<CommentView, "label">): string => label ?? "Comment";

/**
 * `comments` with `comment` in the place of the one on its target. A blank one stays, so that it
 * can be rewritten; see `withoutBlankComments`.
 */
export function withComment(
  comments: readonly CommentView[],
  comment: CommentView,
): readonly CommentView[] {
  const at = comments.findIndex(({ target }) => target === comment.target);
  return at === -1 ? [...comments, comment] : comments.with(at, comment);
}

/** `comments` without the blank ones, or without the blank one on `target` only. */
export const withoutBlankComments = (
  comments: readonly CommentView[],
  target?: string,
): readonly CommentView[] =>
  comments.filter(
    (comment) => comment.text.trim() !== "" || (target !== undefined && comment.target !== target),
  );

/** The comments whose item is not among `targets`. */
export const lostComments = (
  comments: readonly CommentView[],
  targets: ReadonlySet<string>,
): readonly CommentView[] => comments.filter(({ target }) => !targets.has(target));

/** What the user said about `target` in `rounds`, in their order. */
export const earlierComments = (
  rounds: readonly EarlierRound[],
  target: string,
): readonly Readonly<{ round: number; text: string }>[] =>
  rounds.flatMap(({ round, outcome }) =>
    outcome.comments
      .filter((comment) => comment.target === target)
      .map(({ text }) => ({ round, text })),
  );
