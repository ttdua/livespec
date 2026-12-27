import { SvelteSet } from "svelte/reactivity";
import type { TimelineRef, TimelineView } from "../domain.ts";
import type { LiveItem } from "#lib/features/dialogs/index.ts";
import { useTimeline, type Timeline } from "./use-timeline.svelte.ts";

export interface TimelinePanel extends Timeline {
  readonly projectId: string;
  readonly ref: TimelineRef;
  /** The dialog item of the change or Shaping. */
  readonly live: LiveItem;
  isExpanded(key: string): boolean;
  /** Expands a row, or folds it again. */
  toggle(key: string): void;
}

class TimelinePanelState implements TimelinePanel {
  readonly #ref: () => TimelineRef;
  readonly #projectId: () => string;
  readonly live: LiveItem;
  readonly #timeline: Timeline;
  readonly #expanded = new SvelteSet<string>();

  constructor(ref: () => TimelineRef, projectId: () => string, live: LiveItem) {
    this.#ref = ref;
    this.#projectId = projectId;
    this.live = live;
    this.#timeline = useTimeline(ref, live.latest);
  }

  get ref(): TimelineRef {
    return this.#ref();
  }

  get projectId(): string {
    return this.#projectId();
  }

  get view(): TimelineView | undefined {
    return this.#timeline.view;
  }

  get failed(): boolean {
    return this.#timeline.failed;
  }

  get now(): number {
    return this.#timeline.now;
  }

  isExpanded = (key: string): boolean => this.#expanded.has(key);

  toggle = (key: string): void => {
    if (!this.#expanded.delete(key)) this.#expanded.add(key);
  };
}

/** The timeline of a dialog's main panel with its expanded rows, which stay so while it is open. */
export function useTimelinePanel(
  ref: () => TimelineRef,
  projectId: () => string,
  live: LiveItem,
): TimelinePanel {
  return new TimelinePanelState(ref, projectId, live);
}
