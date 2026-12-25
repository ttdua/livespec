import type { RoundOutcome } from "./types.ts";

/** A round's outcome as words: `changes-requested` reads `changes requested`. */
export const outcomeLabel = (kind: RoundOutcome["kind"]): string => kind.replaceAll("-", " ");
