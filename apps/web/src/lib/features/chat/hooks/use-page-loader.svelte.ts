import {
  missedPages,
  newerThan,
  NEWEST_PAGE,
  olderThan,
  withNewer,
  withOlder,
} from "../domain/window.ts";
import type { LoadedPages, PageQuery } from "./use-loaded-pages.svelte.ts";

export type PageEnd = "older" | "newer";

/** A change of the loaded pages that is ready to be shown. */
export interface WindowChange {
  /** Whether a loaded message is still loaded after the change. */
  readonly keeps: (messageId: string) => boolean;
  readonly apply: () => void;
}

/** Shows a change, or drops it by not applying it. */
export type Swap = (change: WindowChange) => Promise<void>;

export interface PageLoader {
  /**
   * Reads the next page at `end`, then hands the change to `swap`; a failed read changes nothing.
   * One page loads at a time: a call for the other end meanwhile runs afterwards, one for the same
   * end is ignored.
   */
  load(end: PageEnd, swap: Swap): Promise<void>;
  /** Replaces the loaded pages by the newest one, read fresh; `false` when it could not be read. */
  toNewest(): Promise<boolean>;
  /** The chat changed: a page being read now is read once more before it is shown. */
  outdate(): void;
}

class PageLoaderState implements PageLoader {
  readonly #loaded: LoadedPages;
  #loading: PageEnd | undefined;
  #queued: { readonly end: PageEnd; readonly swap: Swap } | undefined;
  #changes = 0;

  constructor(loaded: LoadedPages) {
    this.#loaded = loaded;
  }

  load = async (end: PageEnd, swap: Swap): Promise<void> => {
    if (this.#loading !== undefined) {
      if (this.#loading !== end) this.#queued = { end, swap };
      return;
    }
    this.#loading = end;
    try {
      await this.#extend(end, swap);
    } finally {
      this.#loading = undefined;
    }
    const next = this.#queued;
    this.#queued = undefined;
    if (next !== undefined) await this.load(next.end, next.swap);
  };

  toNewest = async (): Promise<boolean> => {
    if (!(await this.#read(this.#loaded.queryOf(NEWEST_PAGE)))) return false;
    this.#queued = undefined;
    this.#loaded.show([NEWEST_PAGE]);
    return true;
  };

  outdate = (): void => {
    this.#changes += 1;
  };

  async #extend(end: PageEnd, swap: Swap): Promise<void> {
    const loaded = this.#loaded;
    const at = end === "older" ? olderThan(loaded.oldest) : newerThan(loaded.newest);
    if (at === undefined) return;
    loaded.anchor();
    const started = loaded.window;
    if (!(await this.#read(loaded.queryOf(at))) || loaded.window !== started) return;
    const next = end === "older" ? withOlder(started, at) : withNewer(started, at);
    const dropped = missedPages(next, started);
    await swap({
      keeps: (messageId) => missedPages(dropped, loaded.holding(messageId)).length > 0,
      apply: () => loaded.show(next),
    });
  }

  /** Reads `query` until no change came in between; `false` when a read failed. */
  async #read(query: PageQuery): Promise<boolean> {
    const changes = this.#changes;
    try {
      await query.refresh();
    } catch {
      return false;
    }
    return changes === this.#changes || this.#read(query);
  }
}

/** Reads pages next to the loaded ones of a chat, and its newest page. */
export function usePageLoader(loaded: LoadedPages): PageLoader {
  return new PageLoaderState(loaded);
}
