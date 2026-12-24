import * as v from "valibot";
import { getItem } from "#lib/features/dialogs/index.ts";
import {
  isLastRead,
  TIMELINE_STEP_KIND,
  timelineStepId,
  type RowDetail,
  type TimelineRef,
} from "../domain.ts";
import { rowDetailSchema } from "../schemas/body.schema.ts";
import { useFirstLoad } from "./use-first-load.svelte.ts";
import { useLiveRefresh, type LiveItem } from "./use-live-refresh.svelte.ts";

export interface RowDetailHook {
  /** `undefined` until loaded; a failed refresh keeps the shown one. */
  readonly detail: RowDetail | undefined;
  /** The detail could not be loaded, or the row is gone. */
  readonly failed: boolean;
}

/** An expanded row or unit step. */
export type ExpandedRow = Readonly<{ key: string; final: boolean }>;

class RowDetailState implements RowDetailHook {
  readonly #query: ReturnType<typeof getItem>;
  readonly #detail: RowDetail | undefined;

  constructor(ref: () => TimelineRef, row: () => ExpandedRow, latest: LiveItem["latest"]) {
    const id = () => timelineStepId(ref(), row().key);
    this.#query = $derived(getItem({ kind: TIMELINE_STEP_KIND, id: id() }));
    this.#detail = $derived.by(() => {
      const parsed = v.safeParse(rowDetailSchema, this.#query.current?.body);
      return parsed.success ? parsed.output : undefined;
    });
    const query = () => this.#query;
    const first = useFirstLoad(TIMELINE_STEP_KIND, id, query);
    const isFirstLast = isLastRead(first.load, row().final);
    const isComplete = () => isFirstLast && first.subject === id() && this.#query.ready;
    useLiveRefresh({
      subject: id,
      query,
      latest: () => (isComplete() ? undefined : latest()),
      shown: () => this.#query.current?.version,
      final: () => row().final,
    });
  }

  get detail(): RowDetail | undefined {
    return this.#detail;
  }

  get failed(): boolean {
    return this.#detail === undefined && (this.#query.ready || this.#query.error !== undefined);
  }
}

/**
 * The detail of an expanded row. It follows `latest` until it was read once after its row turned
 * final: the update that ends a row brings its report.
 */
export function useRowDetail(
  ref: () => TimelineRef,
  row: () => ExpandedRow,
  latest: LiveItem["latest"],
): RowDetailHook {
  return new RowDetailState(ref, row, latest);
}
