const TICK_MS = 60_000;

export interface Now {
  /** Wall clock in ms, advanced every minute for the "since" labels. */
  readonly now: number;
}

class NowState implements Now {
  now = $state(Date.now());

  constructor() {
    $effect(() => {
      const timer = setInterval(() => {
        this.now = Date.now();
      }, TICK_MS);
      return () => clearInterval(timer);
    });
  }
}

export function useNow(): Now {
  return new NowState();
}
