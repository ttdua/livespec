import { browser } from "$app/env";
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

let tab: string | undefined;
/** Names this page's streams (client only); a reload starts new ones, the old connections are gone. */
const tabId = (): string => (tab ??= crypto.randomUUID());

/** The hook the page runs (client only); never set while rendering on the server. */
let activeWatchArgs: (() => readonly WatchArgs[]) | undefined;

/** The streams the page watches now; the dev fixture's e2e helpers ask them to reconnect. */
export const currentWatchArgs = (): readonly WatchArgs[] => activeWatchArgs?.() ?? [];

/** The page's open streams, for a command's `.updates(...)` to reconnect. */
export const activeWatches = (): readonly ReturnType<typeof watchItems>[] =>
  currentWatchArgs().map((args) => watchItems({ ...args, refs: [...args.refs] }));

class StackVersionsState implements StackVersions {
  // Per instance: module state would be shared by every request during SSR.
  #generation = 0;
  latest: readonly WatchArgs[] = [];
  #slotsInUse = 0;
  readonly #live: ReturnType<typeof watchItems>[];
  readonly #versions: Readonly<Record<string, string | null>>;

  constructor(stack: () => DialogStack) {
    // One stream per chunk of 32: a stack up to 32 deep holds one, an empty stack none. Each
    // stack change opens streams of a new generation and the server ends the ones they supersede.
    this.#live = $derived.by(() => {
      const next = stack();
      // The server renders without claiming streams.
      if (!browser) return [];
      // Intentional side effects in the derived: once per stack change, and the generation must
      // grow with each change so the server can order the streams.
      this.latest = watchArgs(tabId(), ++this.#generation, next, this.#slotsInUse);
      this.#slotsInUse = this.latest.filter((args) => args.refs.length > 0).length;
      return this.latest.map((args) => watchItems({ ...args, refs: [...args.refs] }));
    });
    this.#versions = $derived(
      Object.fromEntries(this.#live.flatMap((live) => Object.entries(live.current ?? {}))),
    );
    if (browser) activeWatchArgs = () => this.latest;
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
