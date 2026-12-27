import { useNow, type Now } from "#lib/shared/hooks/use-now.svelte.ts";
import type { TimelineRef, TimelineView } from "../domain.ts";
import { getTimeline } from "../remote/timelines.remote.ts";
import { useLiveRefresh, type LiveItem } from "#lib/features/dialogs/index.ts";

export interface Timeline extends Now {
  /** `undefined` until loaded; a failed refresh keeps the shown one. */
  readonly view: TimelineView | undefined;
  /** The timeline could not be loaded and nothing is shown. */
  readonly failed: boolean;
}

class TimelineState implements Timeline {
  readonly #query: ReturnType<typeof getTimeline>;
  readonly #clock = useNow();

  constructor(ref: () => TimelineRef, latest: LiveItem["latest"]) {
    this.#query = $derived(getTimeline({ kind: ref().kind, id: ref().id }));
    useLiveRefresh({
      subject: () => `${ref().kind}:${ref().id}`,
      query: () => this.#query,
      latest,
      shown: () => this.#query.current?.version,
    });
  }

  get now(): number {
    return this.#clock.now;
  }

  get view(): TimelineView | undefined {
    return this.#query.current;
  }

  get failed(): boolean {
    return !this.#query.ready && this.#query.error !== undefined;
  }
}

/** The timeline of a change or Shaping, kept at the live version `latest` of its dialog item. */
export function useTimeline(ref: () => TimelineRef, latest: LiveItem["latest"]): Timeline {
  return new TimelineState(ref, latest);
}
