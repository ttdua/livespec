import {
  missedPages,
  newerThan,
  NEWEST_PAGE,
  olderThan,
  withNewer,
  withOlder,
  type PageWindow,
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
  /** The page after the loaded ones could not be read, and the loaded pages are still the same. */
  readonly isNewerUnread: boolean;
  /**
   * Reads the next page at `end`, then hands the change to `swap`; a failed read changes nothing.
   * One page loads at a time: a call for the other end meanwhile runs afterwards, one for the same
   * end is ignored.
   */
  load(end: PageEnd, swap: Swap): Promise<void>;
  /** Replaces the loaded pages by the newest one, read fresh; `false` when it could not be read. */
  toNewest(): Promise<boolean>;
  /**
   * The chat changed: a page being read now is read once more before it is shown, and again
   * afterwards when the chat changed during that second read too.
   */
  outdate(): void;
}

class PageLoaderState implements PageLoader {
  readonly #loaded: LoadedPages;
  #loading: PageEnd | undefined;
  #queued: { readonly end: PageEnd; readonly swap: Swap } | undefined;
  #changes = 0;
  #unreadAfter = $state.raw<PageWindow | undefined>();

  constructor(loaded: LoadedPages) {
    this.#loaded = loaded;
  }

  get isNewerUnread(): boolean {
    return this.#unreadAfter === this.#loaded.window;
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
    const newest = this.#loaded.queryOf(NEWEST_PAGE);
    const covered = await this.#read(newest);
    if (covered === undefined) return false;
    this.#queued = undefined;
    this.#loaded.show([NEWEST_PAGE]);
    this.#catchUp(newest, covered);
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
    const query = loaded.queryOf(at);
    const covered = await this.#read(query);
    if (covered === undefined && end === "newer") this.#unreadAfter = started;
    if (covered === undefined || loaded.window !== started) return;
    const next = end === "older" ? withOlder(started, at) : withNewer(started, at);
    const dropped = missedPages(next, started);
    await swap({
      keeps: (messageId) => missedPages(dropped, loaded.holding(messageId)).length > 0,
      apply: () => {
        loaded.show(next);
        this.#catchUp(query, covered);
      },
    });
  }

  /** Returns the number of changes the page covers; `undefined` when it could not be read. */
  async #read(query: PageQuery): Promise<number | undefined> {
    const covered = this.#changes;
    try {
      await query.refresh();
      if (covered === this.#changes) return covered;
      const coveredAgain = this.#changes;
      await query.refresh();
      return coveredAgain;
    } catch {
      return undefined;
    }
  }

  #catchUp(shown: PageQuery, covered: number): void {
    if (covered !== this.#changes) shown.refresh().catch(() => undefined);
  }
}

/** Reads pages next to the loaded ones of a chat, and its newest page. */
export function usePageLoader(loaded: LoadedPages): PageLoader {
  return new PageLoaderState(loaded);
}
