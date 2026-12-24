import type { ActivityDetailView } from "../domain.ts";
import { getActivityDetail } from "../remote/timelines.remote.ts";

export interface ActivityDetail {
  /** `undefined` until loaded. */
  readonly detail: ActivityDetailView | undefined;
  readonly failed: boolean;
  /** Reads a detail that failed again. */
  retry(): Promise<void>;
}

class ActivityDetailState implements ActivityDetail {
  readonly #query: ReturnType<typeof getActivityDetail>;

  constructor(sessionId: () => string, seq: () => number) {
    this.#query = $derived(getActivityDetail({ sessionId: sessionId(), seq: seq() }));
  }

  get detail(): ActivityDetailView | undefined {
    return this.#query.current;
  }

  get failed(): boolean {
    return !this.#query.ready && this.#query.error !== undefined;
  }

  retry = (): Promise<void> => this.#query.refresh().catch(() => undefined);
}

/** The diffs and output of one unfolded activity row; they never change. */
export function useActivityDetail(sessionId: () => string, seq: () => number): ActivityDetail {
  return new ActivityDetailState(sessionId, seq);
}
