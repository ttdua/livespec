import { on } from "svelte/events";
import { atBottom } from "#lib/shared/domain/scroll-end.ts";
import { followingAfter, scrollTarget, type FollowSignal } from "../domain.ts";

export interface FollowEnd {
  /**
   * The element that scrolls, around one element that holds the list with its rows; a button that
   * unfolds a row carries `data-fold`. Returns the detach.
   */
  attach(node: HTMLElement): () => void;
}

/** A row and where it starts within the rows, in px. */
type Anchor = Readonly<{ row: Element; offset: number }>;

const offsetOf = (node: HTMLElement, row: Element): number =>
  row.getBoundingClientRect().top - (node.firstElementChild ?? node).getBoundingClientRect().top;

const anchorAt = (node: HTMLElement, row: Element): Anchor => ({
  row,
  offset: offsetOf(node, row),
});

/** The first row that ends below the top of the view. */
function firstInView(node: HTMLElement): Anchor | undefined {
  const { top } = node.getBoundingClientRect();
  const row = Array.from(node.querySelectorAll("li")).find(
    (li) => li.getBoundingClientRect().bottom > top,
  );
  return row === undefined ? undefined : anchorAt(node, row);
}

class FollowEndState implements FollowEnd {
  #following = true;
  #anchor: Anchor | undefined;
  /** Height of the rows when `#anchor` was taken. */
  #height = 0;
  /** Where the list last scrolled itself, until that scroll is reported. */
  #own: number | undefined;

  attach = (node: HTMLElement): (() => void) => {
    this.#resize(node);
    const offScroll = on(node, "scroll", () => this.#scrolled(node));
    const offClick = on(node, "click", ({ target }) => this.#clicked(node, target), {
      capture: true,
    });
    const resized = new ResizeObserver(() => this.#resize(node));
    resized.observe(node);
    if (node.firstElementChild !== null) resized.observe(node.firstElementChild);
    return () => {
      offScroll();
      offClick();
      resized.disconnect();
    };
  };

  #note(signal: FollowSignal): void {
    this.#following = followingAfter(this.#following, signal);
  }

  /** Keeps the anchor while the rows have changed since it was taken: `#resize` makes up for that. */
  #scrolled(node: HTMLElement): void {
    const own = this.#own !== undefined && Math.abs(node.scrollTop - this.#own) < 1;
    this.#own = undefined;
    this.#note({ kind: "scroll", own, atEnd: atBottom(node) });
    if (node.scrollHeight === this.#height) this.#anchor = firstInView(node);
  }

  #clicked(node: HTMLElement, target: EventTarget | null): void {
    if (!(target instanceof Element)) return;
    const row = target.closest('[data-fold][aria-expanded="false"]')?.closest("li");
    if (row === null || row === undefined) return;
    this.#note({ kind: "unfold" });
    this.#anchor = anchorAt(node, row);
  }

  #resize(node: HTMLElement): void {
    this.#note({
      kind: "resize",
      shrunk: node.scrollHeight < this.#height,
      atEnd: atBottom(node),
    });
    const anchor = this.#anchor;
    const shift = anchor?.row.isConnected === true ? offsetOf(node, anchor.row) - anchor.offset : 0;
    this.#scrollTo(
      node,
      scrollTarget({
        following: this.#following,
        scrollTop: node.scrollTop,
        scrollHeight: node.scrollHeight,
        shift,
      }),
    );
    this.#height = node.scrollHeight;
    this.#anchor = firstInView(node);
  }

  /** Notes the position as its own only when it moves: nothing else is reported as a scroll. */
  #scrollTo(node: HTMLElement, top: number): void {
    const before = node.scrollTop;
    node.scrollTop = top;
    if (node.scrollTop !== before) this.#own = node.scrollTop;
  }
}

/**
 * Scrolls a growing list: the newest rows are in view at first and stay so until the reader
 * scrolls away or unfolds a row; a reader elsewhere keeps their place.
 */
export function useFollowEnd(): FollowEnd {
  return new FollowEndState();
}
