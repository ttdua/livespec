type Disposal = () => void | Promise<void>;

/**
 * Owned-instance ledger of one scope. Records disposers in creation order and disposes them in
 * reverse. A failing step does not stop the others; the failures are thrown together as an
 * `AggregateError`. `close` is idempotent: every call returns the first call's promise.
 */
export class DisposalLedger {
  readonly #owned: Disposal[] = [];
  #closing: Promise<void> | undefined;

  record(dispose: Disposal): void {
    this.#owned.push(dispose);
  }

  /** Runs `before` (e.g. child scopes), then the recorded disposers newest first. */
  close(before: () => Promise<void>): Promise<void> {
    this.#closing ??= this.#run(before);
    return this.#closing;
  }

  async #run(before: () => Promise<void>): Promise<void> {
    const errors: unknown[] = [];
    await settle(errors, before);
    for (const dispose of this.#owned.slice().reverse()) {
      await settle(errors, dispose);
    }
    this.#owned.length = 0;
    if (errors.length > 0) {
      throw new AggregateError(errors, "scope disposal failed");
    }
  }
}

async function settle(errors: unknown[], step: () => void | Promise<void>): Promise<void> {
  try {
    await step();
  } catch (error) {
    errors.push(error);
  }
}
