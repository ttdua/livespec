export type ScrollMetrics = {
  readonly scrollTop: number;
  readonly clientHeight: number;
  readonly scrollHeight: number;
};

/** Pixels from the bottom that still count as "at the bottom". */
export const BOTTOM_SLACK = 24;

export const atBottom = (m: ScrollMetrics): boolean =>
  m.scrollHeight - m.scrollTop - m.clientHeight <= BOTTOM_SLACK;

/**
 * Whether the `New messages` control shows: a message newer than the one last seen arrived while
 * the user is not at the bottom.
 */
export const showNewMessages = (
  bottom: boolean,
  newestId: string | undefined,
  seenId: string | undefined,
): boolean => !bottom && newestId !== undefined && newestId !== seenId;

export type RestoreTarget =
  | { readonly kind: "anchor"; readonly id: string }
  | { readonly kind: "bottom" };

/** Where a freshly shown conversation scrolls: the remembered message when it is loaded, else the newest. */
export function restoreTarget(
  anchor: string | undefined,
  isLoaded: (id: string) => boolean,
): RestoreTarget {
  return anchor !== undefined && isLoaded(anchor)
    ? { kind: "anchor", id: anchor }
    : { kind: "bottom" };
}

/**
 * A newer message follows the user to the bottom only when the view was there as it arrived: the
 * previously followed message (the anchor) still ends inside the viewport, within `BOTTOM_SLACK`.
 * The new row's own height never counts as leaving. Nothing shown before (`followedId` undefined,
 * an empty chat) follows its first message; a missing anchor row for a known followed message never
 * pulls the user.
 */
export const followsArrival = (
  anchor: { readonly bottom: number } | undefined,
  viewport: { readonly bottom: number },
  newestId: string | undefined,
  followedId: string | undefined,
): boolean =>
  newestId !== undefined &&
  newestId !== followedId &&
  (followedId === undefined ||
    (anchor !== undefined && anchor.bottom - viewport.bottom <= BOTTOM_SLACK));
