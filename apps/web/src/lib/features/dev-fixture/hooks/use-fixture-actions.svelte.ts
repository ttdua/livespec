import { activeWatches, dialogMutations } from "#lib/features/dialogs/index.ts";
import { getShortcuts } from "#lib/shared/hooks/use-shortcuts.svelte.ts";
import { pingFixture, touchFixture } from "../remote/fixture.remote.ts";

export interface FixtureActions {
  readonly pressed: number;
  /** Number of `touch` and `ping` calls sent. */
  readonly started: number;
  /** Number of `touch` and `ping` calls that succeeded. */
  readonly done: number;
  /** Changes the item by a command of the page, whose response carries the new item. */
  touch(): Promise<void>;
  /** Runs a command of the page that changes no item. */
  ping(): Promise<void>;
}

class FixtureActionsState implements FixtureActions {
  pressed = $state(0);
  started = $state(0);
  done = $state(0);
  readonly #id: () => string;

  constructor(scope: () => string, id: () => string) {
    this.#id = id;
    const shortcuts = getShortcuts();
    $effect(() =>
      shortcuts.bind(scope(), "r", () => {
        this.pressed++;
      }),
    );
  }

  touch = (): Promise<void> =>
    this.#run(() => touchFixture(this.#id()).updates(...activeWatches()));

  ping = (): Promise<void> => this.#run(() => pingFixture().updates(...activeWatches()));

  async #run(command: () => Promise<void>): Promise<void> {
    this.started++;
    await dialogMutations.run("stack", command, () => undefined);
    this.done++;
  }
}

/** Binds `r` in the dialog's shortcut scope, counts presses, and runs the fixture's commands. */
export function useFixtureActions(scope: () => string, id: () => string): FixtureActions {
  return new FixtureActionsState(scope, id);
}
