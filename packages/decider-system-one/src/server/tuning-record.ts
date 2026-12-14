import type {
  ChangeAction,
  StateAction,
  StepInput,
  StepPlan,
  TuningHistoryEntry,
  TuningState,
} from "../domain/tuning/types.ts";
import type { TuningWrite } from "./ports.ts";
import { StateBook, without } from "./tuning-state-book.ts";
import {
  currentOf,
  newEntry,
  publishTuned,
  writeOf,
  type StoredParameters,
} from "./tuning-entries.ts";
import type { TuningServiceDeps } from "./tuning-types.ts";

type Deps = Pick<TuningServiceDeps, "store" | "bus" | "ids" | "logger">;

/** Collects one step's parameter write, entries and states before the single commit. */
type Draft = {
  readonly book: StateBook;
  readonly entries: TuningHistoryEntry[];
  write: Pick<TuningWrite, "effort" | "tier">;
};

const storedOf = (input: StepInput, mode: StateAction["mode"]): StoredParameters | undefined =>
  input.modes.find((m) => m.mode === mode);

function pendingOf(
  record: StateAction,
  state: TuningState,
  now: Date,
): NonNullable<TuningState["pending"]> {
  const at = record.at ?? state.pending?.at ?? now;
  return { at, reason: record.reason };
}

function driftEntry(deps: Deps, record: StateAction, input: StepInput): TuningHistoryEntry[] {
  const stored = storedOf(input, record.mode);
  if (stored === undefined) return [];
  const value = currentOf(record.parameter, stored);
  return [
    newEntry(deps, {
      parameter: record.parameter,
      mode: record.mode,
      cause: "drift",
      applied: false,
      from: value,
      to: value,
      at: input.now,
      metrics: { ...record.metrics, reason: record.reason },
    }),
  ];
}

function refused(deps: Deps, record: StateAction, draft: Draft): void {
  const { lastRefused } = draft.book.get(record.parameter, record.mode);
  if (record.key === undefined || record.key === lastRefused) return;
  deps.logger.warn("tuned cuts refused", {
    parameter: record.parameter,
    mode: record.mode,
    cuts: record.key,
  });
  const key = record.key;
  draft.book.update(record.parameter, record.mode, (s) => ({ ...s, lastRefused: key }));
}

/** Applies one state record to the draft. */
function applyRecord(deps: Deps, record: StateAction, input: StepInput, draft: Draft): void {
  const { parameter, mode } = record;
  switch (record.kind) {
    case "checked":
      draft.book.update(parameter, mode, (s) => without(s, ["awaitingCheck"]));
      return;
    case "pending":
      draft.book.update(parameter, mode, (s) => ({
        ...s,
        pending: pendingOf(record, s, input.now),
      }));
      return;
    case "clear-pending":
      draft.book.update(parameter, mode, (s) => without(s, ["pending"]));
      return;
    case "drift":
      draft.book.update(parameter, mode, (s) => ({ ...s, drift: { reason: record.reason } }));
      draft.entries.push(...driftEntry(deps, record, input));
      return;
    case "refused":
      refused(deps, record, draft);
  }
}

/** A `tune` lowering (it carries a guard snapshot) or a margin rise awaits its revert check. */
const awaitsCheck = (change: ChangeAction): boolean =>
  change.cause === "tune" &&
  (change.parameter === "lower-margin" || change.metrics.guard !== undefined);

function afterChange(state: TuningState, change: ChangeAction, entry: TuningHistoryEntry) {
  const base = { ...without(state, ["pending"]), lastChangeAt: entry.at };
  if (change.cause === "tune") {
    return awaitsCheck(change)
      ? { ...base, awaitingCheck: { entryId: entry.id, at: entry.at } }
      : base;
  }
  const reverted = without(base, ["awaitingCheck"]);
  return "lowerMargin" in entry.from
    ? { ...reverted, rejectedMargin: entry.from.lowerMargin }
    : reverted;
}

/** Applies the step's one change: the parameter write, its entry and its state. */
function applyChange(deps: Deps, change: ChangeAction, input: StepInput, draft: Draft): void {
  const stored = storedOf(input, change.mode);
  if (stored === undefined) return;
  const entry = newEntry(deps, {
    parameter: change.parameter,
    mode: change.mode,
    cause: change.cause,
    applied: true,
    from: currentOf(change.parameter, stored),
    to: change.to,
    at: input.now,
    metrics: change.metrics,
    ...(change.revertsId === undefined ? {} : { revertsId: change.revertsId }),
  });
  draft.write = writeOf(change.parameter, stored, change.to);
  draft.entries.push(entry);
  draft.book.update(change.parameter, change.mode, (s) => afterChange(s, change, entry));
}

/** Turns a plan into one `commitTuning`, then publishes `decider.tuned` per stored entry. */
export async function recordPlan(deps: Deps, plan: StepPlan, input: StepInput): Promise<void> {
  const draft: Draft = { book: new StateBook(input.states), entries: [], write: {} };
  for (const record of plan.records) applyRecord(deps, record, input, draft);
  if (plan.change !== undefined) applyChange(deps, plan.change, input, draft);
  const states = draft.book.changed();
  if (states.length === 0 && draft.entries.length === 0) return;
  const committed = await deps.store.commitTuning({
    ...draft.write,
    entries: draft.entries,
    states,
  });
  if (!committed.ok) {
    deps.logger.warn("tuning write refused", { code: committed.error.code });
    return;
  }
  await publishTuned(deps, draft.entries);
}
