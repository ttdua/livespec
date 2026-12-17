import { atBottom, showNewMessages } from "../domain/scroll.ts";
import { rememberAnchor, scrollAnchor } from "./chat-memory.svelte.ts";

export interface ChatScroll {
  /** The `New messages` control shows. */
  readonly newMessages: boolean;
  /** The element that scrolls the conversation. */
  attach(node: HTMLElement): () => void;
  /** Scrolls to the newest message. */
  toBottom(): void;
  /** Keeps the view while older messages are added above it. */
  keepView(add: () => Promise<void>): Promise<void>;
}

class ChatScrollState implements ChatScroll {
  readonly #projectId: () => string;
  readonly #newest: () => string | undefined;
  #node: HTMLElement | undefined;
  #bottom = $state(true);
  #seen = $state<string | undefined>();

  constructor(projectId: () => string, newest: () => string | undefined) {
    this.#projectId = projectId;
    this.#newest = newest;
    // A message that arrives while the user is at the bottom scrolls into view.
    $effect(() => {
      const id = this.#newest();
      if (id !== undefined && this.#bottom) queueMicrotask(() => this.toBottom());
    });
  }

  get newMessages(): boolean {
    return showNewMessages(this.#bottom, this.#newest(), this.#seen);
  }

  attach = (node: HTMLElement): (() => void) => {
    this.#node = node;
    this.#restore(node);
    const onScroll = (): void => this.#measure(node);
    node.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      this.#remember(node);
      node.removeEventListener("scroll", onScroll);
      this.#node = undefined;
    };
  };

  /** The remembered message back in view, or the newest when none was remembered. */
  #restore(node: HTMLElement): void {
    const anchor = scrollAnchor(this.#projectId());
    const target =
      anchor === undefined ? null : node.querySelector(`[data-message-id="${CSS.escape(anchor)}"]`);
    if (target === null) node.scrollTop = node.scrollHeight;
    else target.scrollIntoView({ block: "start" });
    this.#measure(node);
  }

  #measure(node: HTMLElement): void {
    this.#bottom = atBottom(node);
    if (this.#bottom) this.#seen = this.#newest();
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
): ChatScroll {
  return new ChatScrollState(projectId, newest);
}
