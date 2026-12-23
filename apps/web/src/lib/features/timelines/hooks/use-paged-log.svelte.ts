import { untrack } from "svelte";
import type { RemoteQuery } from "$app/server";
import { useLiveRefresh, type LiveItem } from "./use-live-refresh.svelte.ts";
import { versionAtOpen } from "./version-at-open.ts";

export interface PagedLog<L> {
  /** Everything loaded, oldest first; `undefined` until the newest page has arrived. */
  readonly log: L | undefined;
  /** The newest page could not be loaded and nothing is shown. */
  readonly failed: boolean;
  readonly loadingOlder: boolean;
  /** The last `loadOlder` failed; calling it again retries. */
  readonly olderFailed: boolean;
  /** Loads the next older page; does nothing while one loads or when there is none. */
  loadOlder(): Promise<void>;
}

export type PagedLogSource<P, L> = Readonly<{
  subject: () => string;
  newest: (subject: string) => RemoteQuery<P>;
  withNewest: (log: L | undefined, page: P) => L;
  /** The page before `log` and how to join it; `undefined` when `log` starts at the beginning. */
  older: (
    subject: string,
    log: L,
  ) => Readonly<{ query: RemoteQuery<P>; join: (log: L, page: P) => L }> | undefined;
}>;

/** A failed query keeps its error while it is cached, so it is read again. */
async function pageOf<P>(query: RemoteQuery<P>): Promise<P> {
  if (query.error !== undefined) await query.refresh();
  return query;
}

class PagedLogState<P, L> implements PagedLog<L> {
  readonly #source: PagedLogSource<P, L>;
  readonly #newest: RemoteQuery<P>;
  #loaded = $state.raw<Readonly<{ subject: string; log: L }> | undefined>();
  #loadingOlder = $state(false);
  #olderFailed = $state(false);

  constructor(source: PagedLogSource<P, L>, item: LiveItem) {
    const { subject, newest } = source;
    this.#source = source;
    this.#newest = $derived(newest(subject()));
    const query = () => this.#newest;
    useLiveRefresh({
      subject,
      query,
      latest: item.latest,
      shown: versionAtOpen(subject, query, item.version),
    });
    $effect(() => this.#absorb(subject(), this.#newest.current));
  }

  get log(): L | undefined {
    return this.#loaded?.subject === this.#source.subject() ? this.#loaded.log : undefined;
  }

  get failed(): boolean {
    return this.log === undefined && this.#newest.error !== undefined;
  }

  get loadingOlder(): boolean {
    return this.#loadingOlder;
  }

  get olderFailed(): boolean {
    return this.#olderFailed;
  }

  loadOlder = async (): Promise<void> => {
    const subject = this.#source.subject();
    const next = this.log === undefined ? undefined : this.#source.older(subject, this.log);
    if (next === undefined || this.#loadingOlder) return;
    this.#loadingOlder = true;
    this.#olderFailed = false;
    try {
      const page = await pageOf(next.query);
      const { log } = this;
      if (log !== undefined && subject === this.#source.subject()) {
        this.#loaded = { subject, log: next.join(log, page) };
      }
    } catch {
      this.#olderFailed = true;
    } finally {
      this.#loadingOlder = false;
    }
  };

  #absorb(subject: string, page: P | undefined): void {
    if (page === undefined) return;
    this.#loaded = {
      subject,
      log: this.#source.withNewest(
        untrack(() => this.log),
        page,
      ),
    };
  }
}

/** A log read page by page from its end: the newest page follows the live item, older ones load on request. */
export function usePagedLog<P, L>(source: PagedLogSource<P, L>, item: LiveItem): PagedLog<L> {
  return new PagedLogState(source, item);
}
