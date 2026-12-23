import { untrack } from "svelte";
import type { RemoteQuery } from "$app/server";
import { dialogMutations } from "#lib/features/dialogs/index.ts";
import { createLiveFollower, type LiveFollower } from "../domain.ts";

const COVER_KEY = "stack";

const cover = {
  covered: () => dialogMutations.covered(COVER_KEY),
  onRelease: (listener: () => void) => dialogMutations.onRelease(COVER_KEY, listener),
};

function after(ms: number, f: () => void): () => void {
  const timer = setTimeout(f, ms);
  return () => clearTimeout(timer);
}

/** The parts of a query a live refresh needs. */
export type Settling = Pick<RemoteQuery<unknown>, "ready" | "error" | "refresh">;

/** What a panel knows of the dialog item it shows. */
export type LiveItem = Readonly<{
  /** Version of the shown item. */
  version: () => string;
  /** Its live version; `undefined` until known, `null` once the item is gone. */
  latest: () => string | null | undefined;
}>;

export type LiveRefresh = Readonly<{
  /** Names what is shown; another subject starts over. */
  subject: () => string;
  query: () => Settling;
  latest: LiveItem["latest"];
  /** The live version the shown data was read at; `undefined` when unknown. */
  shown: () => string | undefined;
  /** The data no longer changes. */
  final?: () => boolean;
}>;

/**
 * Refreshes `query` when `latest` moves past the shown data. The first load is waited for, and so
 * are the commands of the page.
 */
export function useLiveRefresh({ subject, query, latest, shown, final }: LiveRefresh): void {
  const subjectKey = $derived(subject());

  function observe(follower: LiveFollower): void {
    const { ready, error } = query();
    const token = latest();
    const isFinal = final?.() ?? false;
    if (!ready && error === undefined) return;
    if (typeof token === "string") untrack(() => follower.observe(token, isFinal));
  }

  $effect(() => {
    void subjectKey;
    const follower = createLiveFollower({ shown, refresh: () => query().refresh(), cover, after });
    $effect(() => observe(follower));
    return () => follower.dispose();
  });
}
