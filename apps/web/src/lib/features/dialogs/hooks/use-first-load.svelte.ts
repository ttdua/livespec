import { untrack } from "svelte";
import type { RemoteQuery } from "$app/server";
import { browser } from "$app/env";
import { createRequestsInFlight, type FirstLoad } from "../domain.ts";

/** First loads of this page (client only); they outlive the component that started them. */
const requests = createRequestsInFlight();

export interface FirstLoadHook {
  /** What was shown at the mount; `load` says nothing about another subject. */
  readonly subject: string;
  readonly load: FirstLoad;
}

/**
 * How `query` was found at the mount. `name` and `subject` together name the query. `version`, the
 * item's, is kept with a request this mount starts, for a mount that joins it.
 */
export function useFirstLoad(
  name: string,
  subject: () => string,
  query: () => RemoteQuery<unknown>,
  version?: () => string,
): FirstLoadHook {
  const keyOf = (id: string): string => `${name}:${id}`;

  function track(id: string, current: RemoteQuery<unknown>): void {
    const isLoading = !current.ready && current.error === undefined;
    if (!browser || !isLoading || requests.has(keyOf(id))) return;
    void untrack(() => requests.track(keyOf(id), current, version?.()));
  }

  const opened = subject();
  const { ready, error } = query();
  const key = keyOf(opened);
  const load = {
    ready,
    failed: error !== undefined,
    inFlight: requests.has(key),
    startedAt: requests.startedAt(key),
  };
  track(opened, query());
  $effect(() => track(subject(), query()));
  return { subject: opened, load };
}
