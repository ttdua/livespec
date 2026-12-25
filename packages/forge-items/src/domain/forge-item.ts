import type { ForgeItem } from "@livespec/contracts";
import type { ForgeItemRef } from "@livespec/references";

const FRESH_FOR_MS = 60_000;

/** The stored copy of an issue or pull request; `readAt` is when its last read started. */
export type ForgeItemCopy = Readonly<{
  kind: ForgeItemRef["kind"];
  number: number;
  title: string;
  body: string;
  state: "open" | "closed" | "merged";
  version: number;
  readAt: Date;
}>;

export type ForgeItemAnswer =
  | { readonly status: "known"; readonly item: ForgeItemCopy }
  | { readonly status: "missing" }
  | { readonly status: "unread" };

/** An answer from the stored copies; `due` when the item was not read in the last minute. */
export type ForgeItemLookup = ForgeItemAnswer & { readonly due: boolean };

/**
 * `if-old` reads the items not read in the last minute, `now` reads every item, and
 * `after-write` reads every item without joining a read that is already running.
 */
export type LoadMode = "if-old" | "now" | "after-write";

/**
 * The copy after `read`: version 1 for a first copy, raised by 1 when the kind, title, body
 * or state differs. `changed` is true for a new or raised version.
 */
export function applyRead(
  previous: ForgeItemCopy | undefined,
  read: ForgeItem,
  readAt: Date,
): { copy: ForgeItemCopy; changed: boolean } {
  const { kind, number, title, body, state } = read;
  const changed =
    previous === undefined ||
    previous.kind !== kind ||
    previous.title !== title ||
    previous.body !== body ||
    previous.state !== state;
  const version = (previous?.version ?? 0) + (changed ? 1 : 0);
  return { copy: { kind, number, title, body, state, version, readAt }, changed };
}

/** The copy of an item the forge no longer has: it keeps everything but its read time. */
export function applyGone(previous: ForgeItemCopy, readAt: Date): ForgeItemCopy {
  return { ...previous, readAt };
}

/** True when an item was never read, or its last read started at least 60 000 ms before `now`. */
export function isDue(readAt: Date | undefined, now: Date): boolean {
  return readAt === undefined || now.getTime() - readAt.getTime() >= FRESH_FOR_MS;
}

/**
 * The answer for an item of `kind` from what is stored for its number. A copy of the other
 * kind makes the item missing; without a copy it is missing only when `knownMissing`.
 */
export function answerOf(
  kind: ForgeItemRef["kind"],
  copy: ForgeItemCopy | undefined,
  knownMissing: boolean,
): ForgeItemAnswer {
  if (copy === undefined) return { status: knownMissing ? "missing" : "unread" };
  return copy.kind === kind ? { status: "known", item: copy } : { status: "missing" };
}
