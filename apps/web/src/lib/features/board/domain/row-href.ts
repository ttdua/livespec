import type { BoardRow } from "./types.ts";

/** The view of the row's kind with the row's dialog open. */
export const rowHref = (projectId: string, { kind, id }: Pick<BoardRow, "kind" | "id">): string =>
  `/projects/${projectId}${kind === "change" ? "" : "/shapings"}?d=${kind}:${id}`;
