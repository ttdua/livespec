import { tick } from "svelte";
import {
  checkConnection,
  connectionsVersion,
  getConnections,
} from "../remote/connections.remote.ts";

export interface Connections {
  /** The stored list; await it inside a boundary. */
  readonly list: ReturnType<typeof getConnections>;
}

/**
 * The connections list, kept current by the live version: it reads the list again only when the
 * live version is newer than the list's own, so a list set by `checkConnection` costs no request.
 * While this tab's own check runs, the event it publishes can reach the stream before the command
 * answers, so the comparison waits for the answer, which carries the newer list.
 */
export function useConnections(): Connections {
  const live = $derived(connectionsVersion());
  const list = $derived(getConnections());

  async function refreshIfNewer(seen: number): Promise<void> {
    await tick();
    const have = list.current?.version;
    if (have !== undefined && seen > have) await list.refresh();
  }

  $effect(() => {
    if (checkConnection.pending > 0) return;
    const seen = live.current;
    if (seen === undefined) return;
    // The command's list lands in the query cache a tick after its pending count drops: compare then.
    void refreshIfNewer(seen);
  });

  return {
    get list() {
      return list;
    },
  };
}
