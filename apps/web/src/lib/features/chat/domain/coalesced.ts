/**
 * Wraps `run` so that at most one run is in progress and one more follows it, however often the
 * result is called meanwhile. A run that throws or rejects is ignored.
 */
export function coalesced(run: () => Promise<unknown>): () => void {
  let isRunning = false;
  let isAskedAgain = false;
  const start = (): void => {
    isRunning = true;
    void Promise.try(run)
      .catch(() => undefined)
      .finally(() => {
        isRunning = false;
        if (!isAskedAgain) return;
        isAskedAgain = false;
        start();
      });
  };
  return () => {
    if (isRunning) isAskedAgain = true;
    else start();
  };
}
