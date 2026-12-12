import type { DeciderEntry, DeciderStrategy } from "./entry.ts";

export type StartOrder = {
  readonly order: DeciderEntry[];
  readonly startId?: string;
};

/**
 * Orders the enabled entries for one request. `random(n)` must return an index in `0..n-1`.
 * `lastStartId` is the entry that started the previous request; when it is absent or no
 * longer enabled, the request starts at the first enabled entry.
 */
export function startOrder(
  entries: readonly DeciderEntry[],
  strategy: DeciderStrategy,
  lastStartId: string | undefined,
  random: (n: number) => number,
): StartOrder {
  const enabled = entries.filter((e) => e.enabled).toSorted((a, b) => a.position - b.position);
  if (enabled.length === 0) return { order: [] };
  const start = startIndex(enabled, strategy, lastStartId, random);
  const [first, ...rest] = [...enabled.slice(start), ...enabled.slice(0, start)];
  if (first === undefined) return { order: [] };
  return { order: [first, ...rest], startId: first.id };
}

function startIndex(
  enabled: readonly DeciderEntry[],
  strategy: DeciderStrategy,
  lastStartId: string | undefined,
  random: (n: number) => number,
): number {
  if (strategy === "ordered") return 0;
  if (strategy === "random") return random(enabled.length);
  const last = enabled.findIndex((e) => e.id === lastStartId);
  if (last === -1) return 0;
  return (last + 1) % enabled.length;
}
