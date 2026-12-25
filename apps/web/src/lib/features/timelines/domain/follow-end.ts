export type FollowSignal = Readonly<
  /** `own`: the list scrolled itself. */
  | { kind: "scroll"; own: boolean; atEnd: boolean }
  /** The reader unfolds a row. */
  | { kind: "unfold" }
  /** The rows or the view changed their size; `shrunk`: the rows got shorter. */
  | { kind: "resize"; shrunk: boolean; atEnd: boolean }
>;

/**
 * Whether the list keeps its end in view. Only the reader stops it, by scrolling away or by
 * unfolding a row: rows that grow late leave it as it was.
 */
export function followingAfter(following: boolean, signal: FollowSignal): boolean {
  if (signal.kind === "unfold") return false;
  if (signal.kind === "scroll") return signal.own ? following : signal.atEnd;
  return following || (signal.shrunk && signal.atEnd);
}

/**
 * The scroll position once the rows changed. `shift` is how far the row the reader looks at moved
 * within the rows.
 */
export const scrollTarget = ({
  following,
  scrollTop,
  scrollHeight,
  shift,
}: Readonly<{
  following: boolean;
  scrollTop: number;
  scrollHeight: number;
  shift: number;
}>): number => (following ? scrollHeight : scrollTop + shift);
