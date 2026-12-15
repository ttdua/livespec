export type BoardAction = "start" | "pause";

export type BoardRow = Readonly<{
  kind: "change" | "shaping";
  id: string;
  name: string;
  refs: readonly string[];
  waiting: boolean;
  status: string;
  reasons: readonly string[];
  /** ISO time of the last update. */
  updatedAt: string;
  outcome?: "Shipped" | "Abandoned";
  actions: readonly BoardAction[];
  pending?: "Starting…" | "Pausing…";
}>;

export type BoardGroup = Readonly<{
  key: string;
  label: string;
  folded: boolean;
  rows: readonly BoardRow[];
}>;

export type Board = Readonly<{
  /** `<epoch>.<count>`: per project, the count of board events since this instance started. */
  version: string;
  changes: readonly BoardGroup[];
  shapings: readonly BoardGroup[];
}>;
