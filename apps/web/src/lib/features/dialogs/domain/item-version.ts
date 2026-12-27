const PANEL_MARK = "#";

/**
 * A live version with a part for data that only a panel shows: when `panel` alone changes, the
 * dialog does not read its item again.
 */
export const withPanelVersion = (item: string, panel: number): string =>
  `${item}${PANEL_MARK}${panel}`;

/** The part of a live version that changes with the item; other values stay as they are. */
export function itemVersion(version: string): string;
export function itemVersion(version: string | null | undefined): string | null | undefined;
export function itemVersion(version: string | null | undefined): string | null | undefined {
  return version?.split(PANEL_MARK, 1)[0] ?? version;
}

/** The part of a live version that only panels show; `undefined` without one. */
export const panelVersion = (version: string | null | undefined): string | undefined =>
  version?.split(PANEL_MARK, 2)[1];
