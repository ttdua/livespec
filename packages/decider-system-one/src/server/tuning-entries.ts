import type { ProjectMode, TuningParameter } from "@livespec/contracts";
import { publishAfterCommit } from "@livespec/contracts/app";
import type { EffortParameters } from "../domain/effort-params.ts";
import type { TierParameters } from "../domain/tier-params.ts";
import { lineOf } from "../domain/tuning/line.ts";
import {
  applyTunedValue,
  ownValue,
  type TunedValue,
  type TuningHistoryEntry,
} from "../domain/tuning/types.ts";
import type { TuningWrite } from "./ports.ts";
import type { TuningServiceDeps } from "./tuning-types.ts";

/** The stored parameters of one mode. */
export type StoredParameters = {
  readonly effort: EffortParameters;
  readonly tier: TierParameters;
};

/** The own fields of `parameter` in the stored parameters. */
export const currentOf = (parameter: TuningParameter, stored: StoredParameters): TunedValue =>
  parameter === "tier-cuts"
    ? ownValue("tier-cuts", stored.tier)
    : ownValue(parameter, stored.effort);

/** The parameter write that puts `value` into the stored parameters. */
export const writeOf = (
  parameter: TuningParameter,
  stored: StoredParameters,
  value: TunedValue,
): Pick<TuningWrite, "effort" | "tier"> =>
  parameter === "tier-cuts"
    ? { tier: applyTunedValue("tier-cuts", stored.tier, value) }
    : { effort: applyTunedValue(parameter, stored.effort, value) };

/** The stored parameters of `mode`, or undefined when either kind is missing. */
export async function storedParameters(
  deps: Pick<TuningServiceDeps, "store">,
  mode: ProjectMode,
): Promise<StoredParameters | undefined> {
  const [effort, tier] = await Promise.all([
    deps.store.getParameters(mode),
    deps.store.getTierParameters(mode),
  ]);
  return effort === undefined || tier === undefined ? undefined : { effort, tier };
}

/** A history entry with a fresh id and its display line. */
export function newEntry(
  deps: Pick<TuningServiceDeps, "ids">,
  draft: Omit<TuningHistoryEntry, "id" | "line">,
): TuningHistoryEntry {
  const entry = { ...draft, id: deps.ids.next("event") };
  return { ...entry, line: lineOf(entry) };
}

/** Publishes one `decider.tuned` per stored entry; bus failures are logged only. */
export async function publishTuned(
  deps: Pick<TuningServiceDeps, "bus" | "ids" | "logger">,
  entries: readonly TuningHistoryEntry[],
): Promise<void> {
  await publishAfterCommit(
    deps.bus,
    entries.map((e) => ({
      id: deps.ids.next("event"),
      type: "decider.tuned",
      occurredAt: e.at,
      payload: { parameter: e.parameter, mode: e.mode, cause: e.cause, line: e.line },
    })),
    deps.logger,
  );
}
