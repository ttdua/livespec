import { formatDialogRef, type DialogRef } from "./dialog-ref.ts";

export type DialogStack = readonly DialogRef[];

/** Most refs one live stream watches; a deeper stack is watched over several streams. */
export const MAX_WATCHED_DIALOGS = 32;

/** Pushes `ref`; opening the ref already on top returns the same stack. */
export function openDialog(stack: DialogStack, ref: DialogRef): DialogStack {
  const top = stack.at(-1);
  if (top !== undefined && top.kind === ref.kind && top.id === ref.id) return stack;
  return [...stack, ref];
}

export function closeTop(stack: DialogStack): DialogStack {
  return stack.slice(0, -1);
}

/** Keeps entries `0..index`; `index = -1` closes everything. */
export function closeAbove(stack: DialogStack, index: number): DialogStack {
  return stack.slice(0, index + 1);
}

/**
 * The distinct refs of `stack` (each at its first position, bottom to top) split into chunks of at
 * most `size`, one live stream per chunk; an empty stack gives no chunks.
 */
export function chunkRefs(stack: DialogStack, size: number): DialogStack[] {
  const distinct = [...new Map(stack.map((ref) => [formatDialogRef(ref), ref])).values()];
  const chunks: DialogStack[] = [];
  for (let start = 0; start < distinct.length; start += size)
    chunks.push(distinct.slice(start, start + size));
  return chunks;
}

export type OpenOrReturn =
  | { kind: "none" }
  | { kind: "close-above"; index: number }
  | { kind: "open"; stack: DialogStack };

/**
 * Opens `ref` unless it is already in the stack: the top is a no-op, a lower entry (the highest
 * match) is returned to by closing everything above it.
 */
export function openOrReturn(stack: DialogStack, ref: DialogRef): OpenOrReturn {
  const index = stack.findLastIndex((entry) => entry.kind === ref.kind && entry.id === ref.id);
  if (index === -1) return { kind: "open", stack: [...stack, ref] };
  if (index === stack.length - 1) return { kind: "none" };
  return { kind: "close-above", index };
}

/** What one watch stream is asked for: its slot, the stack generation it was opened for, its refs. */
export interface WatchArgs {
  readonly slot: string;
  readonly gen: number;
  readonly refs: DialogStack;
}

/**
 * One `WatchArgs` per chunk of `stack`. The slot (`<tab>/<chunk index>`) names the stream the server
 * keeps for that chunk; a higher `gen` supersedes the stream of the same slot, which the server then
 * closes, so streams of an earlier stack do not hold browser connections. `previousSlots` is how
 * many slots the previous stack used; the ones no longer used come back with empty `refs`.
 */
export function watchArgs(
  tab: string,
  gen: number,
  stack: DialogStack,
  previousSlots = 0,
): WatchArgs[] {
  const chunks = chunkRefs(stack, MAX_WATCHED_DIALOGS);
  const used = chunks.map((refs, index) => ({ slot: `${tab}/${index}`, gen, refs }));
  // A slot the previous stack used and this one does not is claimed with no refs: the server ends it.
  const none: DialogStack = [];
  const released = Array.from({ length: Math.max(0, previousSlots - chunks.length) }, (_, k) => ({
    slot: `${tab}/${chunks.length + k}`,
    gen,
    refs: none,
  }));
  return [...used, ...released];
}
