import type { RemoteQuery } from "$app/server";
import { firstLoadVersion } from "../domain.ts";
import { useFirstLoad } from "./use-first-load.svelte.ts";

/**
 * The version data without one of its own was read at: that of the item its panel opened with.
 * `undefined` until the data has loaded, for data an earlier mount requested and for another
 * subject.
 */
export function useVersionAtOpen(
  name: string,
  subject: () => string,
  query: () => RemoteQuery<unknown>,
  version: () => string,
): () => string | undefined {
  const first = useFirstLoad(name, subject, query);
  const readAt = firstLoadVersion(first.load, version());
  return () => (subject() === first.subject && query().ready ? readAt : undefined);
}
