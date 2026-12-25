import { untrack } from "svelte";
import { on } from "svelte/events";
import { focusAfterUpdate, type ActionFocus } from "../domain.ts";

type ElementOf = () => HTMLElement | null;

export type ActionFocusTargets = Readonly<{
  /** The element around the action buttons, gone while no action is offered. */
  group: ElementOf;
  heading: ElementOf;
}>;

/** `last` had the focus last; a removed element leaves the focus on the page's body. */
function focusState(last: Element | null): ActionFocus["focused"] {
  if (last === null || document.activeElement !== document.body) return "none";
  return last.isConnected ? "shown" : "vanished";
}

/**
 * Keeps the focus with the dialog's actions when a change of `shown` removes the focused button.
 * The focus moves in the same flush as the removal: the dialog's focus trap reacts right after it
 * and would send the focus to the first button of the dialog.
 */
export function useActionFocus(shown: () => unknown, { group, heading }: ActionFocusTargets): void {
  let last: Element | null = null;

  $effect(() => {
    const actions = group();
    if (actions === null) return undefined;
    const offIn = on(actions, "focusin", ({ target }) => {
      last = target instanceof Element ? target : null;
    });
    const offOut = on(actions, "focusout", ({ relatedTarget }) => {
      if (relatedTarget !== null) last = null;
    });
    return () => {
      offIn();
      offOut();
    };
  });

  $effect(() => {
    void shown();
    untrack(() => {
      const actions = group();
      const hasGroup = actions?.isConnected === true;
      const target = focusAfterUpdate({ focused: focusState(last), hasGroup });
      if (target === "keep") return;
      last = null;
      (target === "group" ? actions : heading())?.focus();
    });
  });
}
