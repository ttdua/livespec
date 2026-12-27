export type Sending = "answer" | "message";

/**
 * What the dialog is sending. The answer form and the message box wait for each other, so their
 * responses cannot cross and raise "Content changed".
 */
export interface SubmitLock {
  readonly sending: Sending | undefined;
  /** Marks `sending` until `send` settles. */
  hold<T>(sending: Sending, send: () => Promise<T>): Promise<T>;
}

class SubmitLockState implements SubmitLock {
  #sending = $state<Sending | undefined>();

  get sending(): Sending | undefined {
    return this.#sending;
  }

  hold = async <T>(sending: Sending, send: () => Promise<T>): Promise<T> => {
    this.#sending = sending;
    try {
      return await send();
    } finally {
      this.#sending = undefined;
    }
  };
}

export function useSubmitLock(): SubmitLock {
  return new SubmitLockState();
}
