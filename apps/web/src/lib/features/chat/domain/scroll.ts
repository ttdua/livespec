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
