import {
  formatDialogRef,
  watchArgs,
  type DialogRef,
  type DialogStack,
  type WatchArgs,
} from "../domain.ts";
import { watchItems } from "../remote/item.remote.ts";

export interface StackVersions {
  /** Latest version of `ref`; `null` once gone, `undefined` until known. */
  of(ref: DialogRef): string | null | undefined;
}

/** Names this page's streams; a reload starts new ones and the old connections are already gone. */
const TAB = crypto.randomUUID();
let generation = 0;
let latest: readonly WatchArgs[] = [];

/** The streams the page watches now; the dev fixture's e2e helpers ask them to reconnect. */
export const currentWatchArgs = (): readonly WatchArgs[] => latest;

class StackVersionsState implements StackVersions {
  readonly #live: ReturnType<typeof watchItems>[];
  readonly #versions: Readonly<Record<string, string | null>>;

  constructor(stack: () => DialogStack) {
    // One stream per chunk of 32: a stack up to 32 deep holds one, an empty stack none. Each
    // stack change opens streams of a new generation and the server ends the ones they supersede.
    this.#live = $derived.by(() => {
      latest = watchArgs(TAB, ++generation, stack());
      return latest.map((args) => watchItems({ ...args, refs: [...args.refs] }));
    });
    this.#versions = $derived(
      Object.fromEntries(this.#live.flatMap((live) => Object.entries(live.current ?? {}))),
    );
  }

  of = (ref: DialogRef): string | null | undefined => this.#versions[formatDialogRef(ref)];
}

/** Watches every dialog of the stack over one live stream per chunk of 32 dialogs. */
export function useStackVersions(stack: () => DialogStack): StackVersions {
  return new StackVersionsState(stack);
}
