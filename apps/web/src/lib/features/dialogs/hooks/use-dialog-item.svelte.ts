import { isStale, type DialogRef, type ItemView } from "../domain.ts";
import { liveStep } from "../domain/live-item.ts";
import { getItem } from "../remote/item.remote.ts";
import { dialogMutations } from "./dialog-mutations.ts";

export interface DialogItem {
  /** `false` until the item has loaded for the first time. */
  readonly ready: boolean;
  /** `null` when the kind is unknown or the item is gone. */
  readonly item: ItemView | null;
  /** The live version differs from the rendered one; never for a live kind. */
  readonly stale: boolean;
  reload(): Promise<void>;
}

class DialogItemState implements DialogItem {
  readonly #ref: () => DialogRef;
  readonly #latest: () => string | null | undefined;
  readonly #live: () => boolean;
  readonly #query: ReturnType<typeof getItem>;
  #reloading = $state(false);
  #releases = $state(0);
  #tried: string | null | undefined;

  constructor(ref: () => DialogRef, latest: () => string | null | undefined, live: () => boolean) {
    this.#ref = ref;
    this.#latest = latest;
    this.#live = live;
    this.#query = $derived(getItem(ref()));
    $effect(() =>
      dialogMutations.onRelease("stack", () => {
        this.#releases++;
      }),
    );
    $effect(() => this.#follow());
  }

  get ready(): boolean {
    return this.#query.ready;
  }

  get item(): ItemView | null {
    return this.#query.current ?? null;
  }

  // `latest` is `undefined` while the stream has not delivered the item's first version.
  get stale(): boolean {
    return !this.#live() && isStale(this.#query.current?.version, this.#latest());
  }

  reload = async (): Promise<void> => {
    await getItem(this.#ref()).refresh();
  };

  #follow(): void {
    // `covered` is not reactive: a release re-runs the effect through this count.
    void this.#releases;
    const latest = this.#latest();
    const step = liveStep({
      live: this.#live(),
      rendered: this.#query.current?.version,
      latest,
      tried: this.#tried,
      busy: this.#reloading || this.#query.loading || dialogMutations.covered("stack"),
    });
    if (step === "none") return;
    this.#tried = latest;
    void this.#reloadOnce();
  }

  async #reloadOnce(): Promise<void> {
    this.#reloading = true;
    try {
      await this.reload();
    } catch {
      // The query holds the error and the shown item stays; the next live value tries again.
    } finally {
      this.#reloading = false;
    }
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
