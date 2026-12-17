import type { ChatVersions } from "./views.ts";

export type VersionChange = { readonly before: ChatVersions; readonly now: ChatVersions };

export interface VersionFollower {
  /** A live value arrived; `covered` while a mutation of the chat runs. Returns what to refresh. */
  observe(versions: ChatVersions, covered: boolean): VersionChange | undefined;
  /** The versions a mutation's response carried are the new baseline. */
  rebase(versions: ChatVersions): void;
  /** Compares the latest live value with the baseline, after the cover was released. */
  flush(): VersionChange | undefined;
}

/**
 * Tells which live changes still need a read. The first value only sets where the counters stand;
 * a value skipped while a mutation is covered stays unseen, so `flush` finds it afterwards.
 */
const same = (a: ChatVersions, b: ChatVersions): boolean =>
  a.latest === b.latest && a.routing === b.routing && a.items === b.items;

export function createVersionFollower(): VersionFollower {
  let seen: ChatVersions | undefined;
  let latest: ChatVersions | undefined;
  const take = (): VersionChange | undefined => {
    if (seen === undefined || latest === undefined || same(seen, latest)) return undefined;
    const change = { before: seen, now: latest };
    seen = latest;
    return change;
  };
  return {
    observe(versions, covered) {
      latest = versions;
      if (seen === undefined) {
        seen = versions;
        return undefined;
      }
      return covered ? undefined : take();
    },
    rebase(versions) {
      seen = versions;
      latest ??= versions;
    },
    flush: take,
  };
}
