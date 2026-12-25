export type ScrollMetrics = {
  readonly scrollTop: number;
  readonly clientHeight: number;
  readonly scrollHeight: number;
};

/** Pixels from the bottom that still count as "at the bottom". */
export const BOTTOM_SLACK = 24;

export const atBottom = (m: ScrollMetrics): boolean =>
  m.scrollHeight - m.scrollTop - m.clientHeight <= BOTTOM_SLACK;
