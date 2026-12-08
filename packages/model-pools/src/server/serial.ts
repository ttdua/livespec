/** Runs async functions one after another; a failure does not break the chain. */
export function createSerial(): <T>(fn: () => Promise<T>) => Promise<T> {
  let chain: Promise<unknown> = Promise.resolve();
  return (fn) => {
    const run = chain.then(fn);
    chain = run.catch(() => undefined);
    return run;
  };
}

export type Serial = ReturnType<typeof createSerial>;
