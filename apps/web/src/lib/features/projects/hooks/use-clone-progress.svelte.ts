import { cancelClone, cloneProgress } from "../remote/projects.remote.ts";

export interface CloneProgress {
  /** The job state; `undefined` until the first value arrives, `null` for no job. */
  readonly state: ReturnType<typeof cloneProgress>["current"];
  readonly cancelling: boolean;
  cancel(): Promise<void>;
}

class CloneProgressState implements CloneProgress {
  readonly #id: () => string;
  readonly #live: ReturnType<typeof cloneProgress>;

  constructor(id: () => string) {
    this.#id = id;
    this.#live = $derived(cloneProgress(id()));
  }

  get state() {
    return this.#live.current;
  }

  get cancelling() {
    return cancelClone.pending > 0;
  }

  cancel = async (): Promise<void> => {
    await cancelClone(this.#id());
  };
}

export function useCloneProgress(id: () => string): CloneProgress {
  return new CloneProgressState(id);
}
