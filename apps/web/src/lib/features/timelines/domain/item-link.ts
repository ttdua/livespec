import type { TimelineRef } from "./types.ts";

/** The view of the project that lists the item, with the item's dialog open. */
export const itemLink = (projectId: string, { kind, id }: TimelineRef): string =>
  `/projects/${projectId}${kind === "change" ? "" : "/shapings"}?d=${kind}:${id}`;
