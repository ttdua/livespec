import { estimateTokens } from "./context-budget.ts";

/** A waiting request, an unfinished change or an open Shaping. */
export type StatusItem = Readonly<{
  kind: "request" | "change" | "shaping";
  id: string;
  title: string;
  status: string;
  issues?: readonly number[];
  openedAt: Date;
}>;

export type ClosedItem = Readonly<{ id: string; name: string; outcome: string; closedAt: Date }>;

export type StatusSnapshot = Readonly<{
  project: string;
  open: readonly StatusItem[];
  closed: readonly ClosedItem[];
}>;

type FittedStatus = Readonly<{
  lines: readonly string[];
  missingOpen: number;
  missingClosed: number;
}>;

const oneLine = (text: string): string => text.replaceAll(/\s+/g, " ").trim();

function openLine(item: StatusItem): string {
  const issues =
    item.issues === undefined || item.issues.length === 0
      ? ""
      : ` (issues ${item.issues.map((issue) => `#${issue}`).join(", ")})`;
  return `${item.kind} ${item.id} [${item.status}] ${oneLine(item.title)}${issues}`;
}

const closedLine = (item: ClosedItem): string =>
  `closed change ${item.id} [${item.outcome}] ${oneLine(item.name)}`;

/** The snapshot with its `keptOpen` last opened and `keptClosed` last closed items. */
function withKept(
  project: string,
  open: readonly string[],
  closed: readonly string[],
  keptOpen: number,
  keptClosed: number,
): FittedStatus {
  const missingOpen = open.length - keptOpen;
  const missingClosed = closed.length - keptClosed;
  const note =
    missingOpen + missingClosed === 0
      ? []
      : [
          `Not shown: ${missingOpen} open items (get_status), ${missingClosed} closed changes (search_project).`,
        ];
  return {
    lines: [
      `Project ${oneLine(project)}`,
      ...open.slice(missingOpen),
      ...closed.slice(0, keptClosed),
      ...note,
    ],
    missingOpen,
    missingClosed,
  };
}

/**
 * The lines of the snapshot within `maxTokens`, joined by line breaks: the project, the open items
 * oldest first, the closed changes latest first, and a line on what is missing. Closed changes are
 * left out first, the ones closed earliest first, then open items, the ones opened earliest first.
 * `lines` is empty when not even the project and the line on missing items fit.
 */
export function fitStatus(snapshot: StatusSnapshot, maxTokens: number): FittedStatus {
  const open = snapshot.open
    .toSorted((a, b) => a.openedAt.getTime() - b.openedAt.getTime())
    .map(openLine);
  const closed = snapshot.closed
    .toSorted((a, b) => b.closedAt.getTime() - a.closedAt.getTime())
    .map(closedLine);
  const keeping = (items: number) =>
    withKept(
      snapshot.project,
      open,
      closed,
      Math.min(items, open.length),
      Math.max(items - open.length, 0),
    );
  const fits = (fitted: FittedStatus) => estimateTokens(fitted.lines.join("\n")) <= maxTokens;

  const all = keeping(open.length + closed.length);
  if (fits(all)) return all;
  let most = 0;
  let tooMany = open.length + closed.length;
  while (tooMany - most > 1) {
    const middle = Math.floor((most + tooMany) / 2);
    if (fits(keeping(middle))) most = middle;
    else tooMany = middle;
  }
  const fitted = keeping(most);
  return fits(fitted) ? fitted : { ...fitted, lines: [] };
}
