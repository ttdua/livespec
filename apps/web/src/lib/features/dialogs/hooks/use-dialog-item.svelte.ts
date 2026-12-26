import { untrack } from "svelte";
import { itemVersion, showsStale, type DialogRef, type ItemView } from "../domain.ts";
import { retryDelay } from "#lib/shared/domain/retry-delay.ts";
import { liveStep, type LiveAttempt } from "../domain/live-item.ts";
import { getItem } from "../remote/item.remote.ts";
import { dialogMutations } from "./dialog-mutations.ts";

export interface DialogItem {
  /** `false` until the item has loaded for the first time. */
  readonly ready: boolean;
  /** `null` when the kind is unknown or the item is gone. */
  readonly item: ItemView | null;
  /**
   * The item changed since it was rendered, judged outside the page's own commands; never for a
   * live kind.
   */
  readonly stale: boolean;
  reload(): Promise<void>;
}

class DialogItemState implements DialogItem {
  readonly #ref: () => DialogRef;
  readonly #latest: () => string | null | undefined;
  readonly #live: () => boolean;
  readonly #query: ReturnType<typeof getItem>;
  #reloading = $state(false);
  #shown = $state(false);
  /** Bumped by what `#follow` and `#judge` cannot track: a released cover and a passed retry delay. */
  #wakes = $state(0);
  #tried: LiveAttempt | undefined;
  #retry: ReturnType<typeof setTimeout> | undefined;

  constructor(ref: () => DialogRef, latest: () => string | null | undefined, live: () => boolean) {
    this.#ref = ref;
    this.#latest = latest;
    this.#live = live;
    this.#query = $derived(getItem(ref()));
    $effect(() =>
      dialogMutations.onRelease("stack", () => {
        this.#wakes++;
      }),
    );
    $effect(() => this.#follow());
    $effect.pre(() => this.#judge());
    // On destroy only: the effect reads nothing reactive.
    $effect(() => () => this.#forget());
  }

  get ready(): boolean {
    return this.#query.ready;
  }

  get item(): ItemView | null {
    return this.#query.current ?? null;
  }

  get stale(): boolean {
    return !this.#live() && this.#shown;
  }

  reload = async (): Promise<void> => {
    await getItem(this.#ref()).refresh();
  };

  #follow(): void {
    // `covered` is not reactive, nor is `#tried`: a release or a passed delay re-runs through this.
    void this.#wakes;
    const latest = itemVersion(this.#latest());
    if (latest !== undefined && latest !== this.#tried?.value) this.#forget();
    const step = liveStep({
      live: this.#live(),
      rendered: itemVersion(this.#query.current?.version) ?? undefined,
      latest,
      tried: this.#tried,
      busy: this.#reloading || this.#query.loading || dialogMutations.covered("stack"),
    });
    if (step === "none" || latest === undefined) return;
    const attempt = { value: latest, failures: this.#tried?.failures ?? 0, waited: false };
    this.#tried = attempt;
    void this.#reloadOnce(attempt);
  }

  /**
   * Stores whether the banner shows, before the panels render the new `latest`. `latest` is
   * `undefined` until the stream delivered the item's first version; `covered` is not reactive, so a
   * release re-runs this through `#wakes`.
   */
  #judge(): void {
    void this.#wakes;
    this.#shown = showsStale({
      rendered: this.#query.current?.version,
      latest: this.#latest(),
      covered: dialogMutations.covered("stack"),
      shown: untrack(() => this.#shown),
    });
  }

  async #reloadOnce(attempt: LiveAttempt): Promise<void> {
    this.#reloading = true;
    try {
      await this.reload();
      if (this.#tried === attempt) this.#tried = { ...attempt, failures: 0 };
    } catch {
      // The query holds the error and the shown item stays. A newer value or a destroyed dialog
      // has dropped the attempt: nothing to retry then.
      if (this.#tried === attempt) this.#retryLater({ ...attempt, failures: attempt.failures + 1 });
    } finally {
      this.#reloading = false;
    }
  }

  #retryLater(failed: LiveAttempt): void {
    this.#tried = failed;
    const delay = retryDelay(failed.failures);
    if (delay === undefined) return;
    this.#retry = setTimeout(() => {
      this.#tried = { ...failed, waited: true };
      this.#wakes++;
    }, delay);
  }

  /** Drops the last attempt and its pending retry. */
  #forget(): void {
    clearTimeout(this.#retry);
    this.#tried = undefined;
  }
}

/**
 * `latest` is the item's live version, from the stack's `useStackVersions`; with `live` the item
 * reloads by itself when that version changes.
 */
export function useDialogItem(
  ref: () => DialogRef,
  latest: () => string | null | undefined,
  live: () => boolean,
): DialogItem {
  return new DialogItemState(ref, latest, live);
}
