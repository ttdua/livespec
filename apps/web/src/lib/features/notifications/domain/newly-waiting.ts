import type { WaitingRequest } from "../server/ports.ts";

export type NewlyWaiting = Readonly<{
  fresh: readonly WaitingRequest[];
  seen: ReadonlySet<string>;
}>;

/** Key of a waiting request in a round: a revision after requested changes is a new key. */
export function waitingKey(row: Pick<WaitingRequest, "id" | "round">): string {
  return `${row.id}#${row.round}`;
}

/** Rows whose key is not in `seen`, and the next `seen` pruned to the rows still waiting. */
export function newlyWaiting(
  seen: ReadonlySet<string>,
  rows: readonly WaitingRequest[],
): NewlyWaiting {
  return {
    fresh: rows.filter((row) => !seen.has(waitingKey(row))),
    seen: new Set(rows.map(waitingKey)),
  };
}
