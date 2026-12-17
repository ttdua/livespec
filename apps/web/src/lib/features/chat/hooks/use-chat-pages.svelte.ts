import { mergeEntries, nextCursor } from "../domain/pages.ts";
import type { ChatEntryView, ChatPageView } from "../domain/views.ts";
import { getMessages } from "../remote/chat.remote.ts";
import { loadedCursors, rememberCursor } from "./chat-memory.svelte.ts";

export interface ChatPages {
  /** The first page has loaded. */
  readonly ready: boolean;
  /** The first page failed, e.g. an unknown project. */
  readonly error: string | undefined;
  /** Every loaded entry, newest first. */
  readonly entries: readonly ChatEntryView[];
  readonly hasOlder: boolean;
  /** Loads the next older page; resolves once it has arrived. */
  loadOlder(): Promise<void>;
  /** The loaded pages holding `messageId`, as queries to override and refresh. */
  pagesHolding(messageId: string): readonly ReturnType<typeof getMessages>[];
  /** Refreshes the first page only: a new message changes it, older pages are immutable. */
  refreshFirst(): Promise<void>;
  /** Refreshes every loaded page. */
  refreshAll(): Promise<void>;
}

class ChatPagesState implements ChatPages {
  readonly #id: () => string;
  readonly #first: ReturnType<typeof getMessages>;
  /** The entries earlier reads of the first page held; keeps the older pages gapless. */
  #carry: readonly ChatEntryView[] = [];
  #latched = false;
  #carryProject: string | undefined;

  constructor(id: () => string) {
    this.#id = id;
    this.#first = $derived(getMessages({ projectId: id() }));
  }

  get #older(): readonly ReturnType<typeof getMessages>[] {
    const projectId = this.#id();
    return loadedCursors(projectId).map((cursor) => getMessages({ projectId, cursor }));
  }

  /** Latches: once the first and the remembered older pages have loaded, later pages do not unmount the list. */
  get ready(): boolean {
    if (!this.#latched && this.#first.ready && this.#older.every((q) => q.ready)) {
      this.#latched = true;
    }
    return this.#latched;
  }

  get error(): string | undefined {
    return this.#first.error === undefined ? undefined : "Chat could not be loaded";
  }

  get entries(): readonly ChatEntryView[] {
    const projectId = this.#id();
    if (this.#carryProject !== projectId) {
      this.#carryProject = projectId;
      this.#carry = [];
    }
    const first: ChatPageView | undefined = this.#first.current;
    const entries = mergeEntries(
      first,
      this.#carry,
      this.#older.map((q) => q.current),
    );
    this.#carry = entries;
    return entries;
  }

  get hasOlder(): boolean {
    return (
      nextCursor(
        this.#first.current,
        this.#older.map((q) => q.current),
      ) !== undefined
    );
  }

  loadOlder = async (): Promise<void> => {
    const cursor = nextCursor(
      this.#first.current,
      this.#older.map((q) => q.current),
    );
    if (cursor === undefined) return;
    const projectId = this.#id();
    rememberCursor(projectId, cursor);
    await getMessages({ projectId, cursor });
  };

  pagesHolding = (messageId: string): readonly ReturnType<typeof getMessages>[] =>
    [this.#first, ...this.#older].filter(
      (q) => q.current?.entries.some((e) => e.message.id === messageId) === true,
    );

  refreshFirst = (): Promise<void> => this.#first.refresh();

  refreshAll = async (): Promise<void> => {
    await Promise.all([this.#first, ...this.#older].map((q) => q.refresh()));
  };
}

/** Pages of one chat: the first, plus the older ones the user loaded (kept while the tab is open). */
export function useChatPages(id: () => string): ChatPages {
  return new ChatPagesState(id);
}
