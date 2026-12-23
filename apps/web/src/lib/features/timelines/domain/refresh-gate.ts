export interface RefreshGate {
  /**
   * Refreshes for a live token, one refresh at a time. Tokens that arrive meanwhile cause one more
   * at its end; a token already refreshed for causes none. Resolves once no refresh runs, also
   * after a failure: `run` reports its own errors, and the next token tries again.
   */
  request(token: string): Promise<void>;
}

export function createRefreshGate(run: () => Promise<void>): RefreshGate {
  let wanted: string | undefined;
  let refreshed: string | undefined;
  let busy = false;
  let idle = Promise.resolve();

  async function attempt(token: string | undefined): Promise<void> {
    try {
      await run();
      refreshed = token;
    } catch {
      refreshed = undefined;
    }
  }

  async function refresh(): Promise<void> {
    busy = true;
    let token: string | undefined;
    do {
      token = wanted;
      await attempt(token);
    } while (wanted !== token);
    busy = false;
  }

  return {
    async request(token) {
      wanted = token;
      if (!busy && token !== refreshed) idle = refresh();
      await idle;
    },
  };
}
