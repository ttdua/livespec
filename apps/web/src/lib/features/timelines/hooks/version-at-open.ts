import type { Settling } from "./use-live-refresh.svelte.ts";

/**
 * The version data without one of its own was read at: that of the item its panel opened with.
 * `undefined` until the data has loaded, for a copy loaded earlier and for another subject. Call
 * it when the panel opens.
 */
export function versionAtOpen(
  subject: () => string,
  query: () => Settling,
  version: () => string,
): () => string | undefined {
  const opened = subject();
  const readAt = query().ready ? undefined : version();
  return () => (subject() === opened && query().ready ? readAt : undefined);
}
