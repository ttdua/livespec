export interface LatchedOpen {
  open: boolean;
}

class LatchedOpenState implements LatchedOpen {
  open = $state(false);

  constructor(demands: () => readonly unknown[]) {
    $effect(() => {
      if (demands().length > 0) this.open = true;
    });
  }
}

/**
 * The open state of a disclosure: each new non-empty list of `demands` opens it, and only the user
 * closes it.
 */
export function useLatchedOpen(demands: () => readonly unknown[]): LatchedOpen {
  return new LatchedOpenState(demands);
}
