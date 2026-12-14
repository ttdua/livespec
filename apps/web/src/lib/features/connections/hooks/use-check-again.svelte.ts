import { checkConnection } from "../remote/connections.remote.ts";

export interface CheckAgain {
  /** The failure code of the last check, until the next check starts. */
  readonly failure: string | undefined;
  readonly checking: boolean;
  run(): Promise<void>;
}

class CheckAgainState implements CheckAgain {
  readonly #ref: () => string;
  failure = $state<string | undefined>();
  checking = $state(false);

  constructor(ref: () => string) {
    this.#ref = ref;
  }

  run = async (): Promise<void> => {
    this.checking = true;
    this.failure = undefined;
    try {
      this.failure = (await checkConnection(this.#ref())).failure;
    } catch {
      this.failure = "unavailable";
    } finally {
      this.checking = false;
    }
  };
}

export function useCheckAgain(ref: () => string): CheckAgain {
  return new CheckAgainState(ref);
}
