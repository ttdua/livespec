import type { ChangeId } from "@livespec/contracts";
import type { DecisionRecord } from "../domain/records.ts";
import type { DeciderStore } from "./ports.ts";
import type { DeciderListing } from "./types.ts";

export type Reads = {
  listDeciders(): Promise<DeciderListing>;
  listDecisions(changeId: ChangeId): Promise<readonly DecisionRecord[]>;
};

/** One read per table, whatever the row count; entries hold the key variable name, never a value. */
export function createReads(store: DeciderStore): Reads {
  return {
    async listDeciders() {
      const [entries, strategy] = await Promise.all([store.listEntries(), store.getStrategy()]);
      return { entries, strategy };
    },
    listDecisions: (changeId) => store.listDecisions(changeId),
  };
}
