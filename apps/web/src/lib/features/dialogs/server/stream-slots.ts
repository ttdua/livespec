export interface StreamSlots {
  /**
   * Claims `slot` for the stream of generation `gen` and returns the signal that stream must stop on:
   * it aborts when the client goes away, when a stream of a newer (or the same, after a reconnect)
   * generation claims the slot, or at once if the slot is already held by a newer generation.
   */
  claim(slot: string, gen: number, clientGone: AbortSignal): AbortSignal;
  /** Number of slots currently held. */
  size(): number;
}

interface Holder {
  readonly gen: number;
  readonly stop: AbortController;
}

export function createStreamSlots(): StreamSlots {
  const held = new Map<string, Holder>();
  return {
    claim(slot, gen, clientGone) {
      const stop = new AbortController();
      const current = held.get(slot);
      if (current !== undefined && current.gen > gen) {
        stop.abort();
        return stop.signal;
      }
      current?.stop.abort();
      const holder: Holder = { gen, stop };
      held.set(slot, holder);
      const release = (): void => {
        if (held.get(slot) === holder) held.delete(slot);
        stop.abort();
      };
      if (clientGone.aborted) release();
      else clientGone.addEventListener("abort", release, { once: true });
      return stop.signal;
    },
    size: () => held.size,
  };
}
