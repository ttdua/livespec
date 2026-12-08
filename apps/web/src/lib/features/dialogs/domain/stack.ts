import type { DialogRef } from "./dialog-ref.ts";

export type DialogStack = readonly DialogRef[];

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
