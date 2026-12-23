import type { RowActor } from "./types.ts";

const ACTORS = { user: "you", agent: "agent", application: "livespec" } as const;

export const rowActor = (actor: keyof typeof ACTORS): RowActor => ACTORS[actor];

/** `title`, with the number of a repeated iteration or round: `Plan (2)`. */
export const numbered = (title: string, n: number): string => (n > 1 ? `${title} (${n})` : title);

/** `1 finding`, `2 findings`. */
export const counted = (n: number, noun: string): string => `${n} ${noun}${n === 1 ? "" : "s"}`;

export const shortSha = (sha: string): string => sha.slice(0, 7);

/** The first line of `text` that is not blank, trimmed; `undefined` when there is none. */
export const firstLine = (text: string): string | undefined =>
  text
    .split("\n")
    .map((line) => line.trim())
    .find((line) => line !== "");
