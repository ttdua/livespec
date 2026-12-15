import type { Attachment } from "svelte/attachments";

/** Confirmation toggle that hands keyboard focus to whichever button replaces the clicked one. */
export function useDeleteConfirmation() {
  let confirming = $state(false);
  let restoreFocus = false;

  return {
    get confirming() {
      return confirming;
    },
    open() {
      confirming = true;
    },
    cancel() {
      restoreFocus = true;
      confirming = false;
    },
    /** Focus the confirm button as soon as the prompt mounts. */
    focusOnMount: ((node) => node.focus()) satisfies Attachment<HTMLElement>,
    /** Return focus to the trigger once Cancel remounts it. */
    focusIfRestored: ((node) => {
      if (!restoreFocus) return;
      restoreFocus = false;
      node.focus();
    }) satisfies Attachment<HTMLElement>,
  };
}
