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
let slotsInUse = 0;

/** The streams the page watches now; the dev fixture's e2e helpers ask them to reconnect. */
export const currentWatchArgs = (): readonly WatchArgs[] => latest;

class StackVersionsState implements StackVersions {
  readonly #live: ReturnType<typeof watchItems>[];
  readonly #versions: Readonly<Record<string, string | null>>;

  constructor(stack: () => DialogStack) {
    // One stream per chunk of 32: a stack up to 32 deep holds one, an empty stack none. Each
    // stack change opens streams of a new generation and the server ends the ones they supersede.
    this.#live = $derived.by(() => {
      // Intentional side effects in the derived: this runs on the client only, once per stack
      // change, and the generation must grow with each change so the server can order the streams.
      const next = stack();
      latest = watchArgs(TAB, ++generation, next, slotsInUse);
      slotsInUse = latest.filter((args) => args.refs.length > 0).length;
      return latest.map((args) => watchItems({ ...args, refs: [...args.refs] }));
    });
    this.#versions = $derived(
      Object.fromEntries(this.#live.flatMap((live) => Object.entries(live.current ?? {}))),
    );
    // With an empty stack no dialog reads `of`, so nothing would re-evaluate the derived values and
    // the slots of the closed stack would stay open: this effect keeps them current.
    $effect(() => {
      Object.keys(this.#versions);
    });
  }

  of = (ref: DialogRef): string | null | undefined => this.#versions[formatDialogRef(ref)];
}

/** Watches every dialog of the stack over one live stream per chunk of 32 dialogs. */
export function useStackVersions(stack: () => DialogStack): StackVersions {
  return new StackVersionsState(stack);
}
