const MAX_TURNS = 5000;

const nextTurn = (): Promise<void> =>
  new Promise((resolve) => {
    setImmediate(resolve);
  });

/**
 * Asks `probe` once per event-loop turn until it holds, for work the session pool does in the
 * background. Reads no clock; throws, naming `what`, after 5000 turns.
 */
export async function until(what: string, probe: () => Promise<boolean>): Promise<void> {
  for (let turn = 0; turn < MAX_TURNS; turn++) {
    if (await probe()) return;
    await nextTurn();
  }
  throw new Error(`fixture: ${what} not reached`);
}
