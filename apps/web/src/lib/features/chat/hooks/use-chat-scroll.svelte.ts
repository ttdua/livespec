import { tick, untrack } from "svelte";
import { atBottom, BOTTOM_SLACK } from "#lib/shared/domain/scroll-end.ts";
import { followsArrival, restoreTarget, scrollControl } from "../domain/scroll.ts";
import { isFollowing, NEWEST_PAGE } from "../domain/window.ts";
import {
  rememberAnchor,
  rememberSeen,
  scrollAnchor,
  seenId,
  setPageWindow,
} from "./chat-memory.svelte.ts";
import { messagesInView, rowOf } from "../message-rows.ts";
import type { ChatPages } from "./use-chat-pages.svelte.ts";
import type { WindowChange } from "./use-page-loader.svelte.ts";

export interface ChatScroll {
  /** What the control back to the newest message says; `undefined` at the bottom, where none shows. */
  readonly control: "latest" | "new" | undefined;
  /** The element that scrolls the conversation; call once when it exists. Returns the detach. */
  attach(node: HTMLElement): () => void;
  /** Restores the remembered position once the first messages are rendered. */
  restoreOnce(): void;
  /** Shows the newest message and keeps only the newest page. */
  jump(): Promise<void>;
  /** Applies a window change without moving the view; does nothing when a message in view would be dropped. */
  swap(change: WindowChange): Promise<void>;
}

class ChatScrollState implements ChatScroll {
  readonly #projectId: () => string;
  readonly #pages: ChatPages;
  #node = $state.raw<HTMLElement | undefined>();
  #bottom = $state(true);
  #restored = false;
  #followedId: string | null | undefined;
  #isSwapping = false;
  #isJumping = false;

  constructor(projectId: () => string, pages: ChatPages, ready: () => boolean) {
    this.#projectId = projectId;
    this.#pages = pages;
    $effect(() => {
      if (this.#node !== undefined && ready()) untrack(() => this.restoreOnce());
    });
    $effect(() => {
      const newest = pages.entries[0]?.message.id;
      const { hasNewer } = pages;
      untrack(() => this.#followOrStay(newest, hasNewer));
    });
  }

  get control(): "latest" | "new" | undefined {
    const isAtNewest = this.#bottom && !this.#pages.isNewerUnread;
    return scrollControl(isAtNewest, this.#pages.newestId, seenId(this.#projectId()));
  }

  attach = (node: HTMLElement): (() => void) => {
    const projectId = this.#projectId();
    this.#node = node;
    const onScroll = (): void => this.#recordPosition();
    node.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      if (this.#restored && this.#bottom) setPageWindow(projectId, [NEWEST_PAGE]);
      node.removeEventListener("scroll", onScroll);
      this.#node = undefined;
      this.#restored = false;
    };
  };

  restoreOnce = (): void => {
    const node = this.#node;
    if (node === undefined || this.#restored) return;
    this.#restored = true;
    const target = restoreTarget(
      scrollAnchor(this.#projectId()),
      (id) => rowOf(node, id) !== undefined,
    );
    if (target.kind === "anchor") rowOf(node, target.id)?.scrollIntoView({ block: "start" });
    else node.scrollTop = node.scrollHeight;
    this.#followedId = this.#pages.hasNewer ? null : this.#pages.entries[0]?.message.id;
    this.#recordPosition();
  };

  jump = async (): Promise<void> => {
    if (this.#isJumping) return;
    this.#isJumping = true;
    const isShown = isFollowing(this.#pages.window) || (await this.#pages.toNewest());
    await tick();
    this.#isJumping = false;
    if (isShown) this.#toBottom();
    else this.#recordPosition();
  };

  swap = async (change: WindowChange): Promise<void> => {
    const node = this.#node;
    if (node === undefined || !this.#restored || this.#isJumping) return;
    const inView = messagesInView(node);
    if (!inView.every(({ id }) => change.keeps(id))) return;
    const first = inView[0]?.row;
    const top = first?.getBoundingClientRect().top ?? 0;
    this.#isSwapping = true;
    change.apply();
    await tick();
    node.scrollTop += (first?.getBoundingClientRect().top ?? 0) - top;
    this.#isSwapping = false;
    this.#followOrStay(this.#pages.entries[0]?.message.id, this.#pages.hasNewer);
    this.#recordPosition();
  };

  get #settledNode(): HTMLElement | undefined {
    return this.#restored && !this.#isSwapping && !this.#isJumping ? this.#node : undefined;
  }

  #followOrStay(newest: string | undefined, hasNewer: boolean): void {
    const node = this.#settledNode;
    if (node === undefined || newest === undefined) return;
    if (newest === this.#followedId) {
      if (hasNewer) this.#recordPosition();
      return;
    }
    const follows = followsArrival(
      this.#followedRow(node)?.getBoundingClientRect(),
      node.getBoundingClientRect(),
      newest,
      this.#followedId,
    );
    this.#followedId = follows || !hasNewer ? newest : null;
    if (follows) this.#toBottom();
    else this.#recordPosition();
  }

  #recordPosition(): void {
    const node = this.#settledNode;
    if (node === undefined) return;
    const { hasNewer, entries } = this.#pages;
    if (hasNewer ? this.#showsFollowed(node) : atBottom(node)) {
      if (hasNewer) return;
      this.#bottom = true;
      this.#followedId = entries[0]?.message.id;
      rememberSeen(this.#projectId(), this.#followedId);
      rememberAnchor(this.#projectId(), undefined);
      return;
    }
    this.#bottom = false;
    if (hasNewer) this.#followedId = null;
    this.#pages.anchor();
    rememberAnchor(this.#projectId(), messagesInView(node)[0]?.id);
  }

  #followedRow(node: HTMLElement): HTMLElement | undefined {
    return typeof this.#followedId === "string" ? rowOf(node, this.#followedId) : undefined;
  }

  #showsFollowed(node: HTMLElement): boolean {
    const row = this.#followedRow(node);
    if (row === undefined) return false;
    const below = row.getBoundingClientRect().bottom - node.getBoundingClientRect().bottom;
    return below <= BOTTOM_SLACK;
  }

  #toBottom(): void {
    const node = this.#node;
    if (node === undefined) return;
    node.scrollTop = node.scrollHeight;
    this.#recordPosition();
  }
}

/** Keeps the view of the conversation in place while `pages` change, and at its newest message at the bottom. */
export function useChatScroll(
  projectId: () => string,
  pages: ChatPages,
  ready: () => boolean,
): ChatScroll {
  return new ChatScrollState(projectId, pages, ready);
}
