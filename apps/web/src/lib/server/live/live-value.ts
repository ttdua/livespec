import { signalStream } from "./signal-stream.ts";

/**
 * Yields the current value, then re-reads after each signal and yields when it differs. Subscribes
 * before the first read so a change between read and subscription is not lost.
 */
export async function* liveValue<T>(
  read: () => Promise<T>,
  subscribe: (onSignal: () => void) => () => void,
  abort: AbortSignal,
  equal: (a: T, b: T) => boolean = Object.is,
): AsyncGenerator<T> {
  const signals = signalStream(subscribe, abort);
  try {
    let last = await read();
    yield last;
    for await (const _ of signals) {
      const next = await read();
      if (equal(last, next)) continue;
      last = next;
      yield next;
    }
  } finally {
    await signals.return?.();
  }
}
