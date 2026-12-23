import { untrack } from "svelte";
import { atBottom } from "#lib/shared/domain/scroll-end.ts";
import { activityScroll } from "../domain.ts";

type Rows = readonly Readonly<{ seq: number }>[];

export interface FollowEnd {
  /** The element that scrolls the rows, around one element with all of them; returns the detach. */
  attach(node: HTMLElement): () => void;
}

class FollowEndState implements FollowEnd {
  #node: HTMLElement | undefined;
  /** Sizes of the last layout: of the rows before a change of them reaches the screen. */
  #height = 0;
  #view = 0;
  #first: number | undefined;

  constructor(rows: () => Rows | undefined) {
    // Runs with the new rows in the DOM and before their layout is observed.
    $effect(() => {
      const first = rows()?.[0]?.seq;
      if (first !== undefined) untrack(() => this.#place(first));
    });
  }

  attach = (node: HTMLElement): (() => void) => {
    this.#node = node;
    this.#toEnd(node);
    // The content grows as rows unfold; the view shrinks as the panels around it load.
    const resized = new ResizeObserver(() => {
      if (node.clientHeight !== this.#view && this.#wasAtEnd(node)) this.#toEnd(node);
      this.#record(node);
    });
    resized.observe(node);
    if (node.firstElementChild !== null) resized.observe(node.firstElementChild);
    return () => {
      resized.disconnect();
      this.#node = undefined;
    };
  };

  #wasAtEnd({ scrollTop }: HTMLElement): boolean {
    return atBottom({ scrollTop, clientHeight: this.#view, scrollHeight: this.#height });
  }

  #record(node: HTMLElement): void {
    this.#height = node.scrollHeight;
    this.#view = node.clientHeight;
  }

  #toEnd(node: HTMLElement): void {
    node.scrollTop = node.scrollHeight;
    this.#record(node);
  }

  #place(first: number): void {
    const node = this.#node;
    const opened = this.#first !== undefined;
    const prepended = this.#first !== undefined && first < this.#first;
    this.#first = first;
    if (node === undefined) return;
    const move = activityScroll({ opened, atEnd: this.#wasAtEnd(node), prepended });
    if (move === "end") return this.#toEnd(node);
    if (move === "keep") node.scrollTop += node.scrollHeight - this.#height;
    this.#record(node);
  }
}

/**
 * Scrolls a growing list: the newest rows are in view at first, older rows added above keep the
 * reader's place, and new ones follow only a reader at the end.
 */
export function useFollowEnd(rows: () => Rows | undefined): FollowEnd {
  return new FollowEndState(rows);
}
