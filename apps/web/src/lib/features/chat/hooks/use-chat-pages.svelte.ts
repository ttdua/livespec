import { aboutMessage } from "../domain/question.ts";
import type { ChatEntryView, PagePosition } from "../domain/views.ts";
import { missedPages, newerThan, olderThan, type PageWindow } from "../domain/window.ts";
import { isReopening } from "./chat-memory.svelte.ts";
import { useLoadedPages, type LoadedPages, type PageQuery } from "./use-loaded-pages.svelte.ts";
import { useNewestId, type NewestId } from "./use-newest-id.svelte.ts";
import {
  usePageLoader,
  type PageEnd,
  type PageLoader,
  type Swap,
} from "./use-page-loader.svelte.ts";
import { useReopening } from "./use-reopening.svelte.ts";

export interface ChatPages {
  /** The loaded pages can be shown; `false` while a chat opened again reads them. */
  readonly ready: boolean;
  /** Set only while no page was ever shown. */
  readonly error: string | undefined;
  /** Every loaded entry, newest first. */
  readonly entries: readonly ChatEntryView[];
  readonly window: PageWindow;
  readonly hasOlder: boolean;
  /** The chat holds messages newer than the loaded ones. */
  readonly hasNewer: boolean;
  /** The page after the loaded ones could not be read, and the loaded pages are still the same. */
  readonly isNewerUnread: boolean;
  /** The newest message of the chat, loaded or not; `undefined` while unknown. */
  readonly newestId: string | undefined;
  /** Fetches the next page, then hands the window change to `swap`. A failure changes nothing. */
  load(direction: PageEnd, swap: Swap): Promise<void>;
  /** Fixes the newest page to its position; does nothing when already anchored. */
  anchor(): void;
  /** Replaces the window by the newest page, read fresh; `false` when it could not be read. */
  toNewest(): Promise<boolean>;
  /** The page to name in a send; empty while the newest page is not loaded. */
  newestPages(): readonly PagePosition[];
  /** The loaded pages holding the message `messageId` or a question about it. */
  pagesAbout(messageId: string): readonly PagePosition[];
  queriesOf(pages: readonly PagePosition[]): readonly PageQuery[];
  /**
   * After a send that named the pages `named`: reads the newest page when it is loaded and was not
   * named or its refresh failed, or the newest id when it is not loaded. Never rejects.
   */
  settleSend(named: readonly PagePosition[]): Promise<void>;
  /**
   * After a redirect of the message `messageId` or a pick for it: reads the loaded pages holding it
   * or a question about it that are not in `named` or whose refresh failed. With `isPosted`, a
   * message arrived while it ran: the newest page is read too when it is loaded and not named, or
   * the newest id when it is not loaded. Never rejects.
   */
  settleRouting(
    messageId: string,
    named: readonly PagePosition[],
    isPosted: boolean,
  ): Promise<void>;
  /** A message was posted: reads the newest loaded page, or only the newest id. */
  refreshNewest(): Promise<void>;
  /** Refreshes every loaded page. */
  refreshAll(): Promise<void>;
}

class ChatPagesState implements ChatPages {
  readonly #id: () => string;
  readonly #loaded: LoadedPages;
  readonly #loader: PageLoader;
  readonly #newestId: NewestId;
  readonly hasOlder: boolean;
  readonly hasNewer: boolean;

  constructor(id: () => string, live: boolean) {
    this.#id = id;
    this.#loaded = useLoadedPages(id);
    this.#loader = usePageLoader(this.#loaded);
    this.hasOlder = $derived(olderThan(this.#loaded.oldest) !== undefined);
    this.hasNewer = $derived(newerThan(this.#loaded.newest) !== undefined);
    this.#newestId = useNewestId(id, () => live && this.ready && this.hasNewer);
    if (live) useReopening(id, this.#loaded);
  }

  get ready(): boolean {
    return !isReopening(this.#id()) && this.#loaded.queries.every((query) => query.ready);
  }

  get error(): string | undefined {
    if (isReopening(this.#id())) return undefined;
    const failed = this.#loaded.queries.some((query) => !query.ready && query.error !== undefined);
    return failed ? "Chat could not be loaded" : undefined;
  }

  get entries(): readonly ChatEntryView[] {
    return this.#loaded.entries;
  }

  get window(): PageWindow {
    return this.#loaded.window;
  }

  get newestId(): string | undefined {
    return this.hasNewer ? this.#newestId.current : this.entries[0]?.message.id;
  }

  get isNewerUnread(): boolean {
    return this.#loader.isNewerUnread;
  }

  load = (direction: PageEnd, swap: Swap): Promise<void> => this.#loader.load(direction, swap);

  anchor = (): void => this.#loaded.anchor();

  toNewest = (): Promise<boolean> => this.#loader.toNewest();

  newestPages = (): readonly PagePosition[] => (this.hasNewer ? [] : this.window.slice(0, 1));

  pagesAbout = (messageId: string): readonly PagePosition[] => [
    ...new Set(aboutMessage(this.entries, messageId).flatMap((id) => this.#loaded.holding(id))),
  ];

  queriesOf = (pages: readonly PagePosition[]): readonly PageQuery[] =>
    pages.map((at) => this.#loaded.queryOf(at));

  settleSend = async (named: readonly PagePosition[]): Promise<void> => {
    this.#loader.outdate();
    await Promise.allSettled([
      this.#refreshMissed(named, this.newestPages()),
      this.#newestId.refresh(),
    ]);
  };

  settleRouting = async (
    messageId: string,
    named: readonly PagePosition[],
    isPosted: boolean,
  ): Promise<void> => {
    this.#loader.outdate();
    const holding = this.pagesAbout(messageId);
    const arrived = isPosted ? missedPages(holding, this.newestPages()) : [];
    await Promise.allSettled([
      this.#refreshMissed(named, [...holding, ...arrived]),
      isPosted ? this.#newestId.refresh() : undefined,
    ]);
  };

  refreshNewest = async (): Promise<void> => {
    this.#loader.outdate();
    await Promise.all([this.#refresh(this.newestPages()), this.#newestId.refresh()]);
  };

  refreshAll = async (): Promise<void> => {
    this.#loader.outdate();
    await this.#refresh(this.window);
  };

  async #refreshMissed(
    named: readonly PagePosition[],
    wanted: readonly PagePosition[],
  ): Promise<void> {
    const failed = wanted.filter((at) => this.#loaded.queryOf(at).error !== undefined);
    const refreshed = missedPages(failed, named);
    await this.#refresh(missedPages(refreshed, wanted));
  }

  async #refresh(pages: readonly PagePosition[]): Promise<void> {
    await Promise.all(this.queriesOf(pages).map((query) => query.refresh()));
  }
}

/** The pages of one chat, kept while the tab is open. Only a `live` one reopens it and reads its newest id. */
export function useChatPages(id: () => string, live: boolean): ChatPages {
  return new ChatPagesState(id, live);
}
