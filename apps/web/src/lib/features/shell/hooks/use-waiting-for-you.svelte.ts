import { waitingForYou } from "../remote/attention.remote.ts";

export interface WaitingForYou {
  /** Open requests waiting for the user; 0 until the first value arrives. */
  readonly count: number;
}

export function useWaitingForYou(id: () => string): WaitingForYou {
  const live = $derived(waitingForYou(id()));
  return {
    get count() {
      return live.current ?? 0;
    },
  };
}
