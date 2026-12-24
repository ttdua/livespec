import { untrack } from "svelte";
import { atBottom } from "#lib/shared/domain/scroll-end.ts";
import { followsArrival, restoreTarget, showNewMessages } from "../domain/scroll.ts";
import { rememberAnchor, scrollAnchor } from "./chat-memory.svelte.ts";

export interface ChatScroll {
  /** The `New messages` control shows. */
  readonly newMessages: boolean;
  /** The element that scrolls the conversation; call once when it exists. Returns the detach. */
  attach(node: HTMLElement): () => void;
  /** Restores the remembered position once the first messages are rendered. */
  restoreOnce(): void;
  /** Scrolls to the newest message. */
  toBottom(): void;
  /** Keeps the view while older messages are added above it. */
  keepView(add: () => Promise<void>): Promise<void>;
}

class ChatScrollState implements ChatScroll {
  readonly #projectId: () => string;
  readonly #newest: () => string | undefined;
  readonly #ready: () => boolean;
  #node: HTMLElement | undefined;
  #bottom = $state(true);
  #seen = $state<string | undefined>();
  #restored = false;
  #followed: string | undefined;

  constructor(projectId: () => string, newest: () => string | undefined, ready: () => boolean) {
    this.#projectId = projectId;
    this.#newest = newest;
    this.#ready = ready;
    // The first rendered list restores the remembered position, once.
    $effect(() => {
      if (this.#ready()) untrack(() => this.restoreOnce());
    });
    // A newer message follows the user only when they were at the bottom as it arrived.
    $effect(() => {
      const id = this.#newest();
      untrack(() => this.#arrive(id));
    });
  }

  /** Decides from the position now, read from the node, not from the last handled scroll event. */
  #arrive(id: string | undefined): void {
    const node = this.#node;
    if (!this.#restored || node === undefined || id === undefined || id === this.#followed) return;
    const followed = this.#followed;
    const anchor = followed === undefined ? undefined : this.#find(node, followed);
    if (
      followsArrival(anchor?.getBoundingClientRect(), node.getBoundingClientRect(), id, followed)
    ) {
      this.#followed = id;
      queueMicrotask(() => this.toBottom());
    } else this.#bottom = false;
  }

  get newMessages(): boolean {
    return showNewMessages(this.#bottom, this.#newest(), this.#seen);
  }

  attach = (node: HTMLElement): (() => void) => {
    this.#node = node;
    const onScroll = (): void => this.#measure(node);
    node.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      if (this.#restored) this.#remember(node);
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
      (id) => this.#find(node, id) !== null,
    );
    if (target.kind === "anchor") this.#find(node, target.id)?.scrollIntoView({ block: "start" });
    else node.scrollTop = node.scrollHeight;
    this.#followed = this.#newest();
    this.#measure(node);
  };

  #find(node: HTMLElement, id: string): Element | null {
    return node.querySelector(`[data-message-id="${CSS.escape(id)}"]`);
  }

  #measure(node: HTMLElement): void {
    const bottom = atBottom(node);
    if (bottom !== this.#bottom) this.#bottom = bottom;
    if (!bottom) return;
    // Back at the bottom: the newest message is the one in view, so the next arrival anchors on it.
    const newest = untrack(() => this.#newest());
    this.#seen = newest;
    this.#followed = newest;
  }

  /** On close: the first message in view, or nothing when the user is at the bottom. */
  #remember(node: HTMLElement): void {
    if (atBottom(node)) return rememberAnchor(this.#projectId(), undefined);
    const top = node.getBoundingClientRect().top;
    const first = Array.from(node.querySelectorAll<HTMLElement>("[data-message-id]")).find(
      (el) => el.getBoundingClientRect().bottom > top,
    );
    rememberAnchor(this.#projectId(), first?.dataset["messageId"]);
  }

  toBottom = (): void => {
    const node = this.#node;
    if (node === undefined) return;
    node.scrollTop = node.scrollHeight;
    this.#measure(node);
  };

  keepView = async (add: () => Promise<void>): Promise<void> => {
    const node = this.#node;
    const before = node === undefined ? 0 : node.scrollHeight - node.scrollTop;
    await add();
    await Promise.resolve();
    if (node !== undefined) node.scrollTop = node.scrollHeight - before;
  };
}

export function useChatScroll(
  projectId: () => string,
  newest: () => string | undefined,
  ready: () => boolean,
): ChatScroll {
  return new ChatScrollState(projectId, newest, ready);
}
