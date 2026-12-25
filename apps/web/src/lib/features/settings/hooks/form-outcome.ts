import { tick } from "svelte";

export type EnhancedForm = {
  readonly element: Pick<HTMLFormElement, "isConnected" | "reset">;
  submit(): PromiseLike<boolean>;
  /** Holds `gone` when the edited entry no longer exists; such a submission saved nothing. */
  readonly result?: { readonly gone?: string | undefined } | undefined;
};

type Submission = {
  /** Sends the form; by default its own `submit`. */
  readonly submit?: () => PromiseLike<boolean>;
  /** Receives `gone` of an answered submission; a refused form is not reported. */
  readonly answered?: (gone: string | undefined) => void;
};

/**
 * Submits `form` and, after a save, resets it to the saved values if it is still on the page.
 * Resolves with whether the save was accepted; a refused form, or one whose entry is gone, keeps what
 * was typed.
 */
export async function submitAndReset(
  form: EnhancedForm,
  { submit = () => form.submit(), answered }: Submission = {},
): Promise<boolean> {
  if (!(await submit())) return false;
  const gone = form.result?.gone;
  answered?.(gone);
  if (gone !== undefined) return false;
  await tick();
  if (form.element.isConnected) form.element.reset();
  return true;
}
