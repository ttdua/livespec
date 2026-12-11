import {
  domainError,
  err,
  ok,
  type DomainError,
  type EventBus,
  type IdGenerator,
  type Logger,
  type Clock,
  type Result,
} from "@livespec/contracts";
import { publishAfterCommit } from "@livespec/contracts/app";
import type { DecisionRecord } from "../domain/records.ts";
import type { DeciderStore } from "./ports.ts";

export type DecisionDraft = Omit<DecisionRecord, "id" | "occurredAt">;
export type CommitError = DomainError<"store-failed" | "decision-exists">;

export type DecisionRecorder = {
  /** Stores the record, then publishes `decider.decided`; a store failure publishes nothing. */
  commit(draft: DecisionDraft): Promise<Result<DecisionRecord, CommitError>>;
};

type Deps = {
  store: DeciderStore;
  bus: EventBus;
  ids: IdGenerator;
  clock: Clock;
  logger: Logger;
};

export function createDecisionRecorder(deps: Deps): DecisionRecorder {
  const { store, bus, ids, clock, logger } = deps;

  async function insert(record: DecisionRecord): Promise<Result<void, CommitError>> {
    try {
      return await store.insertDecision(record);
    } catch (error) {
      logger.error("decision record failed", {
        kind: record.kind,
        error: error instanceof Error ? error.message : "unknown",
      });
      return err(domainError("store-failed", "the decision could not be recorded"));
    }
  }

  return {
    async commit(draft) {
      const record: DecisionRecord = {
        ...draft,
        id: ids.next("event"),
        occurredAt: clock.now(),
      };
      const stored = await insert(record);
      if (!stored.ok) return stored;
      await publishAfterCommit(
        bus,
        [
          {
            id: ids.next("event"),
            type: "decider.decided",
            occurredAt: record.occurredAt,
            projectId: record.projectId,
            payload: {
              decision: record.kind,
              entry: record.entry,
              failedEntries: record.failedEntries,
            },
          },
        ],
        logger,
      );
      return ok(record);
    },
  };
}
