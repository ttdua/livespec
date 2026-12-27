import { getShortcuts } from "#lib/shared/hooks/use-shortcuts.svelte.ts";
import { submitsAnswer } from "../domain.ts";

type SubmitShortcutInput = Readonly<{
  /** The shortcut scope of the dialog, its `dialogKey`. */
  scope: () => string;
  /** The dialog is the top one; two dialogs of one request share a scope. */
  top: () => boolean;
  /** The answer form; `null` while none is shown. */
  form: () => HTMLFormElement | null;
}>;

function focusedForm(): { form: HTMLFormElement | null } | null {
  const focused = document.activeElement;
  return focused === null ? null : { form: focused.closest("form") };
}

/** Submits the answer form of the top dialog with `mod+enter`, unless another form has the focus. */
export function useSubmitShortcut({ scope, top, form }: SubmitShortcutInput): void {
  const shortcuts = getShortcuts();

  function submit(): void {
    const answerForm = form();
    if (answerForm !== null && submitsAnswer(focusedForm(), answerForm)) answerForm.requestSubmit();
  }

  $effect(() => (top() ? shortcuts.bind(scope(), "mod+enter", submit) : undefined));
}
