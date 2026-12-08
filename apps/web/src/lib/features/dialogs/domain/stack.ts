import { formatDialogRef, type DialogRef } from "./dialog-ref.ts";

export type DialogStack = readonly DialogRef[];

/** Most dialogs one live stream watches; deeper ones (below the top 32) get no change banner. */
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
 * The distinct refs of `stack` to watch for changes, bottom to top, at most `limit` of them; past
 * the limit the refs nearest the top win, since only the top dialog takes input.
 */
export function watchedRefs(stack: DialogStack, limit: number): DialogStack {
  const seen = new Set<string>();
  const picked: DialogRef[] = [];
  for (let i = stack.length - 1; i >= 0 && picked.length < limit; i--) {
    const ref = stack[i]!;
    const key = formatDialogRef(ref);
    if (seen.has(key)) continue;
    seen.add(key);
    picked.push(ref);
  }
  return picked.reverse();
}
