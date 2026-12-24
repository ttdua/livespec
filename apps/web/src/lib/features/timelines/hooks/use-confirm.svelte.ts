export interface Confirm {
  /** The question is shown. */
  readonly asking: boolean;
  /** Shows the question, or hides it again; does nothing while busy. */
  toggle(): void;
  cancel(): void;
  /** Hides the question and runs the action; while busy it does nothing and the question stays. */
  confirm(): void;
}

class ConfirmState implements Confirm {
  readonly #trigger: () => HTMLElement | null;
  readonly #action: () => void;
  readonly #busy: () => boolean;
  asking = $state(false);

  constructor(trigger: () => HTMLElement | null, action: () => void, busy: () => boolean) {
    this.#trigger = trigger;
    this.#action = action;
    this.#busy = busy;
  }

  toggle = (): void => {
    if (!this.#busy()) this.asking = !this.asking;
  };

  cancel = (): void => {
    this.asking = false;
    this.#trigger()?.focus();
  };

  confirm = (): void => {
    if (this.#busy()) return;
    this.cancel();
    this.#action();
  };
}

/** A question asked before `action` runs; the focus returns to `trigger` once it is answered. */
export function useConfirm(
  trigger: () => HTMLElement | null,
  action: () => void,
  busy: () => boolean,
): Confirm {
  return new ConfirmState(trigger, action, busy);
}
