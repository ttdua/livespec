import type { Attachment } from "svelte/attachments";
import { on } from "svelte/events";

export interface OutcomeFocus {
  /** On what wraps the answer form. */
  readonly form: Attachment<HTMLElement>;
  /** On the outcome that replaces the form; it takes the focus when the form had it. */
  readonly outcome: Attachment<HTMLElement>;
}

/**
 * Keeps the focus when an accepted answer replaces the form. The focus moves in the same flush as
 * the removal: the dialog's focus trap reacts right after it. A removed element gets a `focusout`
 * without a related target, so the form still counts as focused then.
 */
export function useOutcomeFocus(): OutcomeFocus {
  let inForm = false;
  return {
    form: (element) => {
      const offIn = on(element, "focusin", () => {
        inForm = true;
      });
      const offOut = on(element, "focusout", ({ relatedTarget }) => {
        if (relatedTarget instanceof Node && !element.contains(relatedTarget)) inForm = false;
      });
      return () => {
        offIn();
        offOut();
      };
    },
    outcome: (element) => {
      if (inForm) element.focus();
      inForm = false;
    },
  };
}
