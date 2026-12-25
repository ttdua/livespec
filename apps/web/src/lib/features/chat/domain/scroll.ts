import { BOTTOM_SLACK } from "#lib/shared/domain/scroll-end.ts";

/**
 * Whether the `New messages` control shows: a message newer than the one last seen arrived while
 * the user is not at the bottom.
 */
export const showNewMessages = (
  bottom: boolean,
  newestId: string | undefined,
  seenId: string | undefined,
): boolean => !bottom && newestId !== undefined && newestId !== seenId;

/**
 * The control under the conversation: none at the bottom; away from it `new` when the chat holds a
 * newer message than the one last seen, else `latest`.
 */
export const scrollControl = (
  bottom: boolean,
  newestId: string | undefined,
  seenId: string | undefined,
): "latest" | "new" | undefined => {
  if (bottom) return undefined;
  return newestId !== undefined && newestId !== seenId ? "new" : "latest";
};

export type RestoreTarget =
  { readonly kind: "anchor"; readonly id: string } | { readonly kind: "bottom" };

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
 * an empty chat) follows its first message; a cleared followed message (`followedId` null) and a
 * missing anchor row for a known followed message never pull the user.
 */
export const followsArrival = (
  anchor: { readonly bottom: number } | undefined,
  viewport: { readonly bottom: number },
  newestId: string | undefined,
  followedId: string | null | undefined,
): boolean =>
  newestId !== undefined &&
  newestId !== followedId &&
  followedId !== null &&
  (followedId === undefined ||
    (anchor !== undefined && anchor.bottom - viewport.bottom <= BOTTOM_SLACK));
