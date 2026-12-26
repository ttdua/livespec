import { untrack } from "svelte";
import { NEWEST_PAGE } from "../domain/window.ts";
import { markOpened, setReopening, wasOpen } from "./chat-memory.svelte.ts";
import type { LoadedPages, PageQuery } from "./use-loaded-pages.svelte.ts";

/** Reads a cached page again and any other page once; a failure stays in the query. */
const readFresh = (query: PageQuery): Promise<unknown> =>
  query.ready || query.error !== undefined ? query.refresh() : Promise.resolve(query);

async function reopen(
  projectId: string,
  loaded: LoadedPages,
  isClosed: () => boolean,
): Promise<void> {
  setReopening(projectId, true);
  await Promise.allSettled(loaded.queries.map(readFresh));
  if (isClosed()) return;
  if (loaded.queries.some((query) => !query.ready)) {
    loaded.show([NEWEST_PAGE]);
    await Promise.allSettled(loaded.queries.map((query) => query.refresh()));
    if (isClosed()) return;
  }
  setReopening(projectId, false);
}

/**
 * Reads the remembered pages of a chat again when it was open before in this tab; `isReopening`
 * holds meanwhile. When one of them cannot be read, only the newest page is loaded.
 */
export function useReopening(id: () => string, loaded: LoadedPages): void {
  $effect(() => {
    const projectId = id();
    const closing = new AbortController();
    untrack(() => {
      if (wasOpen(projectId)) void reopen(projectId, loaded, () => closing.signal.aborted);
    });
    return () => {
      closing.abort();
      setReopening(projectId, false);
      markOpened(projectId);
    };
  });
}
