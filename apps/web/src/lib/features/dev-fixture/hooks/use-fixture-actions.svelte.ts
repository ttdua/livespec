import { getShortcuts } from "#lib/shared/hooks/use-shortcuts.svelte.ts";

export interface FixtureActions {
  readonly pressed: number;
}

class FixtureActionsState implements FixtureActions {
  pressed = $state(0);

  constructor(scope: () => string) {
    const shortcuts = getShortcuts();
    $effect(() =>
      shortcuts.bind(scope(), "r", () => {
        this.pressed++;
      }),
    );
  }
}

/** Binds `r` in the dialog's shortcut scope and counts presses. */
export function useFixtureActions(scope: () => string): FixtureActions {
  return new FixtureActionsState(scope);
}
