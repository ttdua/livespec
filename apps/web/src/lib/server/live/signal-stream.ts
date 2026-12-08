/**
 * Turns `subscribe` into an async iterable of coalesced signals. Subscribes eagerly (unless already
 * aborted) so no signal between creation and the first `next()` is lost. Abort or `return()`
 * unsubscribes once and resolves a pending `next()` as done: kit's teardown calls `return()`, which
 * queues behind a pending `next()`, so the abort signal is what ends the wait.
 */
export function signalStream(
  subscribe: (onSignal: () => void) => () => void,
  abort: AbortSignal,
): AsyncIterableIterator<void> {
  let pending = false;
  let waiter: ((r: IteratorResult<void>) => void) | undefined;
  let ended = abort.aborted;
  let unsubscribe: (() => void) | undefined;

  const end = (): void => {
    ended = true;
    abort.removeEventListener("abort", end);
    const off = unsubscribe;
    unsubscribe = undefined;
    off?.();
    settle();
  };
  const settle = (): void => {
    const w = waiter;
    waiter = undefined;
    w?.({ value: undefined, done: true });
  };

  if (!ended) {
    unsubscribe = subscribe(() => {
      if (ended) return;
      if (waiter !== undefined) {
        const w = waiter;
        waiter = undefined;
        w({ value: undefined, done: false });
      } else {
        pending = true;
      }
    });
    abort.addEventListener("abort", end, { once: true });
  }

  const iterator: AsyncIterableIterator<void> = {
    next() {
      if (ended) return Promise.resolve({ value: undefined, done: true });
      if (pending) {
        pending = false;
        return Promise.resolve({ value: undefined, done: false });
      }
      return new Promise((resolve) => {
        waiter = resolve;
      });
    },
    return() {
      end();
      return Promise.resolve({ value: undefined, done: true });
    },
    [Symbol.asyncIterator]() {
      return iterator;
    },
  };
  return iterator;
}
