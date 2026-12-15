import type { Board, BoardAction, BoardRow } from "./types.ts";

const LABEL = { start: "Starting…", pause: "Pausing…" } as const;

/** Optimistic override: marks the clicked change row and removes its actions. */
export function markPending(board: Board, changeId: string, action: BoardAction): Board {
  const mark = (row: BoardRow): BoardRow =>
    row.kind === "change" && row.id === changeId
      ? { ...row, pending: LABEL[action], actions: [] }
      : row;
  return {
    ...board,
    changes: board.changes.map((group) => ({ ...group, rows: group.rows.map(mark) })),
  };
}
