import {
  answered,
  NO_DISCOVERY,
  refusalText,
  started,
  type Discovery,
  type DiscoveryAnswer,
} from "../domain/discovery.ts";
import { discoverOrchestratorModels } from "../remote/orchestrator-providers.remote.ts";

export interface DiscoveryHook {
  readonly state: Discovery;
  /** Asks for the models of the provider; a newer call replaces one that is still running. */
  readonly discover: () => Promise<void>;
}

const ask = (providerId: string): Promise<DiscoveryAnswer> =>
  discoverOrchestratorModels(providerId).then(
    (models) => ({ models }),
    (cause: unknown) => ({ refusal: refusalText(cause) }),
  );

class DiscoveryState implements DiscoveryHook {
  #state = $state.raw<Discovery>(NO_DISCOVERY);
  readonly #providerId: () => string;

  constructor(providerId: () => string) {
    this.#providerId = providerId;
  }

  get state() {
    return this.#state;
  }

  discover = async (): Promise<void> => {
    const asked = started(this.#state);
    this.#state = asked;
    const answer = await ask(this.#providerId());
    this.#state = answered(this.#state, asked.call, answer);
  };
}

/** The discovery of one provider; used in the provider's row, it ends with it. */
export function useDiscovery(providerId: () => string): DiscoveryHook {
  return new DiscoveryState(providerId);
}
