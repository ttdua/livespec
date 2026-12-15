import type { Attachment } from "svelte/attachments";

type FocusTarget = "trigger" | "reason" | null;

/**
 * Confirmation toggle that hands keyboard focus to whichever element replaces the clicked one:
 * the confirm button on open; on Cancel or a refusal, the trigger, or the held reason when the
 * trigger is disabled because work is in progress.
 */
export function useDeleteConfirmation(held: () => boolean) {
  let confirming = $state(false);
  let focusTarget = $state<FocusTarget>(null);

  /** Focuses `node` when `target` is pending; reading the state re-runs it after a later cancel. */
  const focusWhen =
    (target: Exclude<FocusTarget, null>): Attachment<HTMLElement> =>
    (node) => {
      if (focusTarget !== target) return;
      focusTarget = null;
      node.focus();
    };

  return {
    get confirming() {
      return confirming;
    },
    open() {
      confirming = true;
    },
    cancel() {
      focusTarget = held() ? "reason" : "trigger";
      confirming = false;
    },
    /** Focus the confirm button as soon as the prompt mounts. */
    focusOnMount: ((node) => node.focus()) satisfies Attachment<HTMLElement>,
    /** Return focus to the trigger after a cancel. */
    focusIfRestored: focusWhen("trigger"),
    /** Move focus to the held reason after a cancel while the trigger is disabled. */
    focusReasonIfRestored: focusWhen("reason"),
  };
}
