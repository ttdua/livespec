import type { DomainError, EventBus, ProjectMode, Result } from "@livespec/contracts";
import type { EffortParameters } from "../domain/effort-params.ts";
import type { TierParameters } from "../domain/tier-params.ts";
import type { TargetDraft, TuningHistoryEntry, TuningPolicy } from "../domain/tuning/types.ts";
import * as edits from "./tuning-edits.ts";
import { overview, type TuningOverview } from "./tuning-overview.ts";
import { createTuningQueue } from "./tuning-queue.ts";
import { runStep } from "./tuning-step.ts";
import type { TuningServiceDeps } from "./tuning-types.ts";

export type TuningService = {
  /** Runs one tuning step over every mode on the tuning queue. */
  step(): Promise<void>;
  /** Resolves when the tuning queue is empty. */
  idle(): Promise<void>;
  /** Enqueues a step after each `session` or `effort` decision; returns the unsubscribe. */
  attach(bus: EventBus): () => void;
  undo(id: string): Promise<Result<TuningHistoryEntry, DomainError<"not-latest" | "not-found">>>;
  editEffortParameters(
    p: EffortParameters,
  ): Promise<Result<void, DomainError<"invalid-parameters">>>;
  editTierParameters(p: TierParameters): Promise<Result<void, DomainError<"invalid-parameters">>>;
  setTargets(t: TargetDraft): Promise<Result<void, DomainError<"invalid-targets">>>;
  setPolicy(p: TuningPolicy): Promise<Result<void, DomainError<"invalid-policy">>>;
  history(q: { mode?: ProjectMode; limit: number }): Promise<readonly TuningHistoryEntry[]>;
  overview(): Promise<TuningOverview>;
};

export function createTuningService(deps: TuningServiceDeps): TuningService {
  const queue = createTuningQueue();
  const traced = (): Promise<void> => deps.tracer.span("deciders.tune", () => runStep(deps));
  const logged = async (): Promise<void> => {
    try {
      await traced();
    } catch (error) {
      deps.logger.error("tuning step failed", {
        error: error instanceof Error ? error.message : "unknown",
      });
    }
  };
  // writes share the step's queue, so a step never plans from states an edit is changing
  const exclusive = <T>(fn: () => Promise<T>): Promise<T> => queue.run(fn);
  return {
    step: () => exclusive(traced),
    idle: () => queue.idle(),
    attach: (bus) =>
      bus.subscribe("decider.decided", (event) => {
        if (event.payload.decision === "session" || event.payload.decision === "effort") {
          queue.enqueue(logged);
        }
      }),
    undo: (id) => exclusive(() => edits.undo(deps, id)),
    editEffortParameters: (p) => exclusive(() => edits.editEffortParameters(deps, p)),
    editTierParameters: (p) => exclusive(() => edits.editTierParameters(deps, p)),
    setTargets: (t) => exclusive(() => edits.setTargets(deps, t)),
    setPolicy: (p) => edits.setPolicy(deps, p),
    history: (q) => deps.store.listHistory({ ...q }),
    overview: () => overview(deps),
  };
}
