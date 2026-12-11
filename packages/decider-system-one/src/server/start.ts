import type { DeciderEntry } from "../domain/entry.ts";
import { startOrder } from "../domain/start-order.ts";
import type { DeciderStore } from "./ports.ts";
import type { Serial } from "./serial.ts";

type Deps = { store: DeciderStore; serial: Serial; random: (n: number) => number };

/**
 * Picks the order of one request. The read of entries and strategy, the choice and the new
 * cursor happen in one serial step, so concurrent requests never share a start index.
 */
export function createStartReserver(deps: Deps): () => Promise<DeciderEntry[]> {
  const { store, serial, random } = deps;
  let lastStartId: string | undefined;
  return () =>
    serial(async () => {
      const [entries, strategy] = await Promise.all([store.listEntries(), store.getStrategy()]);
      const { order, startId } = startOrder(entries, strategy, lastStartId, random);
      lastStartId = startId ?? lastStartId;
      return order;
    });
}
