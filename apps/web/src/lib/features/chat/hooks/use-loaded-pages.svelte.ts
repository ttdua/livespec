import type { ChatEntryView, ChatPageView, PagePosition } from "../domain/views.ts";
import { anchorOf, isFollowing, type PageWindow } from "../domain/window.ts";
import { getMessages } from "../remote/chat.remote.ts";
import { isReopening, pageWindow, setPageWindow } from "./chat-memory.svelte.ts";
import { rereadChips } from "./reread-chips.ts";

export type PageQuery = ReturnType<typeof getMessages>;

export interface LoadedPages {
  /** The positions of the loaded pages, newest first. */
  readonly window: PageWindow;
  /** The queries of `window`, in its order. */
  readonly queries: readonly PageQuery[];
  /** Every loaded entry, newest first. */
  readonly entries: readonly ChatEntryView[];
  readonly newest: ChatPageView | undefined;
  readonly oldest: ChatPageView | undefined;
  /** The query of the page at `at`, loaded or not. */
  queryOf(at: PagePosition): PageQuery;
  /** The loaded pages holding `messageId`. */
  holding(messageId: string): readonly PagePosition[];
  /** Fixes the newest page to its position; does nothing when already fixed or not read yet. */
  anchor(): void;
  /**
   * Makes `pages` the loaded ones; read their queries first, or the conversation has a gap. Cached
   * chips of the messages that join are read again, except while the chat reopens.
   */
  show(pages: PageWindow): void;
}

class LoadedPagesState implements LoadedPages {
  readonly #id: () => string;
  readonly queries: readonly PageQuery[];
  readonly entries: readonly ChatEntryView[];

  constructor(id: () => string) {
    this.#id = id;
    this.queries = $derived(this.window.map((at) => this.queryOf(at)));
    this.entries = $derived(this.queries.flatMap((query) => query.current?.entries ?? []));
  }

  get window(): PageWindow {
    return pageWindow(this.#id());
  }

  get newest(): ChatPageView | undefined {
    return this.queries[0]?.current;
  }

  get oldest(): ChatPageView | undefined {
    return this.queries.at(-1)?.current;
  }

  queryOf = (at: PagePosition): PageQuery => getMessages({ projectId: this.#id(), ...at });

  holding = (messageId: string): readonly PagePosition[] =>
    this.window.filter(
      (_, i) =>
        this.queries[i]?.current?.entries.some((entry) => entry.message.id === messageId) === true,
    );

  anchor = (): void => {
    const following = this.queries[0];
    const page = following?.current;
    if (page === undefined || !isFollowing(this.window)) return;
    const at = anchorOf(page);
    const anchored = this.queryOf(at);
    anchored.set(page);
    if (following?.loading === true) anchored.refresh().catch(() => undefined);
    this.show([at]);
  };

  show = (pages: PageWindow): void => {
    const projectId = this.#id();
    if (!isReopening(projectId)) {
      const joining = pages.flatMap((at) => this.queryOf(at).current?.entries ?? []);
      rereadChips(projectId, joining, this.entries);
    }
    setPageWindow(projectId, pages);
  };
}

/** The loaded pages of one chat; every panel of the chat shares them while the tab is open. */
export function useLoadedPages(id: () => string): LoadedPages {
  return new LoadedPagesState(id);
}
