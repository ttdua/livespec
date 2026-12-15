import { refreshRepositories, searchRepositories } from "../remote/projects.remote.ts";

export const DEBOUNCE_MS = 250;

export interface RepositorySearchView {
  /** The search text, bound to the input. */
  text: string;
  /** The search for the chosen connection and the debounced text; `undefined` without a connection. */
  readonly results: ReturnType<typeof searchRepositories> | undefined;
  readonly refreshing: boolean;
  refresh(): Promise<void>;
}

class RepositorySearchState implements RepositorySearchView {
  readonly #connection: () => string;
  text = $state("");
  #debounced = $state("");

  constructor(connection: () => string) {
    this.#connection = connection;
    $effect(() => {
      const next = this.text;
      const timer = setTimeout(() => {
        this.#debounced = next;
      }, DEBOUNCE_MS);
      return () => clearTimeout(timer);
    });
  }

  get results() {
    const connection = this.#connection();
    return connection === ""
      ? undefined
      : searchRepositories({ connection, text: this.#debounced });
  }

  get refreshing() {
    return refreshRepositories.pending > 0;
  }

  refresh = async (): Promise<void> => {
    const connection = this.#connection();
    if (connection === "") return;
    await refreshRepositories(connection);
    await this.results?.refresh();
  };
}

/** Debounced repository search for the connection `connection()` names. Call during component init. */
export function useRepositorySearch(connection: () => string): RepositorySearchView {
  return new RepositorySearchState(connection);
}
