import type { DialogRef, DialogStack } from "./domain.ts";

/** What dialog content and actions can do with the stack; implemented by `use-dialog-stack`. */
export interface DialogStackHook {
  readonly stack: DialogStack;
  open(ref: DialogRef): void;
  /** Opens `ref`, or returns to it (closing the dialogs above) when already in the stack. */
  openOrReturn(ref: DialogRef): void;
  closeTop(): void;
  /** Closes everything above `index`; `-1` closes all. */
  closeAbove(index: number): void;
}
