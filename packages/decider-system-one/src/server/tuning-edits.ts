import { domainError, err, ok, type DomainError, type Result } from "@livespec/contracts";
import type { TuningParameter } from "@livespec/contracts";
import type { EffortParameters } from "../domain/effort-params.ts";
import type { TierParameters } from "../domain/tier-params.ts";
import { sameCuts } from "../domain/tuning/position.ts";
import {
  EPS,
  type TargetDraft,
  type TunedValue,
  type TuningHistoryEntry,
  type TuningPolicy,
} from "../domain/tuning/types.ts";
import type { TuningWrite } from "./ports.ts";
import { StateBook, without } from "./tuning-state-book.ts";
import {
  currentOf,
  newEntry,
  publishTuned,
  storedParameters,
  writeOf,
  type StoredParameters,
} from "./tuning-entries.ts";
import type { TuningServiceDeps } from "./tuning-types.ts";

type Deps = Pick<TuningServiceDeps, "store" | "bus" | "ids" | "logger" | "clock">;
type InvalidParameters = DomainError<"invalid-parameters">;

const UNDOABLE = new Set(["tune", "revert", "user"]);
/** History read to find the latest applied entry; unapplied entries are only drift stops. */
const RECENT = 50;

const sameValue = (a: TunedValue, b: TunedValue): boolean =>
  "lowerMargin" in a && "lowerMargin" in b
    ? Math.abs(a.lowerMargin - b.lowerMargin) <= EPS
    : sameCuts(a, b);

/** Commits entries, parameters and touched states in one write, then publishes the entries. */
async function commit(
  deps: Deps,
  write: Pick<TuningWrite, "effort" | "tier">,
  entries: readonly TuningHistoryEntry[],
  book: StateBook,
): Promise<Result<void, InvalidParameters>> {
  const committed = await deps.store.commitTuning({ ...write, entries, states: book.changed() });
  if (committed.ok) await publishTuned(deps, entries);
  return committed;
}

/** `undo(id)`: restores `from` of the latest applied change of its parameter and mode. */
export async function undo(
  deps: Deps,
  id: string,
): Promise<Result<TuningHistoryEntry, DomainError<"not-latest" | "not-found">>> {
  const target = await deps.store.findHistory(id);
  if (target === undefined) return err(domainError("not-found", `no tuning entry ${id}`));
  const [recent, states, stored] = await Promise.all([
    deps.store.listHistory({ mode: target.mode, parameter: target.parameter, limit: RECENT }),
    deps.store.getTuningStates(),
    storedParameters(deps, target.mode),
  ]);
  const latest = recent.find((e) => e.applied);
  if (latest?.id !== target.id || !UNDOABLE.has(target.cause) || stored === undefined) {
    return err(domainError("not-latest", `tuning entry ${id} is not the latest applied change`));
  }
  const entry = newEntry(deps, {
    parameter: target.parameter,
    mode: target.mode,
    cause: "undo",
    applied: true,
    from: currentOf(target.parameter, stored),
    to: target.from,
    at: deps.clock.now(),
    metrics: { reason: "undo" },
    revertsId: target.id,
  });
  const book = new StateBook(states);
  book.update(target.parameter, target.mode, (s) => ({
    ...without(s, ["awaitingCheck"]),
    lastChangeAt: entry.at,
  }));
  const committed = await commit(
    deps,
    writeOf(target.parameter, stored, target.from),
    [entry],
    book,
  );
  if (!committed.ok) {
    return err(domainError("not-latest", `tuning entry ${id} cannot be restored`));
  }
  return ok(entry);
}

/** One `user` entry and a fresh cooldown for each parameter whose own fields changed. */
async function ownerEdit(
  deps: Deps,
  parameters: readonly TuningParameter[],
  stored: StoredParameters,
  edited: StoredParameters,
  write: Pick<TuningWrite, "effort" | "tier">,
): Promise<Result<void, InvalidParameters>> {
  const at = deps.clock.now();
  const book = new StateBook(await deps.store.getTuningStates());
  const entries: TuningHistoryEntry[] = [];
  for (const parameter of parameters) {
    const from = currentOf(parameter, stored);
    const to = currentOf(parameter, edited);
    if (sameValue(from, to)) continue;
    const mode = edited.effort.mode;
    entries.push(
      newEntry(deps, {
        parameter,
        mode,
        cause: "user",
        applied: true,
        from,
        to,
        at,
        metrics: { reason: "owner edit" },
      }),
    );
    book.update(parameter, mode, (s) => ({
      ...without(s, ["drift", "pending", "awaitingCheck"]),
      lastChangeAt: at,
    }));
  }
  return commit(deps, write, entries, book);
}

const missing = (): Result<void, InvalidParameters> =>
  err(domainError("invalid-parameters", "the mode has no stored parameters to edit"));

/** Owner edit of a mode's effort cuts and margin. */
export async function editEffortParameters(
  deps: Deps,
  p: EffortParameters,
): Promise<Result<void, InvalidParameters>> {
  const stored = await storedParameters(deps, p.mode);
  if (stored === undefined) return missing();
  const edited = { ...stored, effort: p };
  return ownerEdit(deps, ["effort-cuts", "lower-margin"], stored, edited, { effort: p });
}

/** Owner edit of a mode's tier cuts. */
export async function editTierParameters(
  deps: Deps,
  p: TierParameters,
): Promise<Result<void, InvalidParameters>> {
  const stored = await storedParameters(deps, p.mode);
  if (stored === undefined) return missing();
  return ownerEdit(deps, ["tier-cuts"], stored, { ...stored, tier: p }, { tier: p });
}

/** Stores a target mix and clears the pending and drift states of its cut set. */
export async function setTargets(
  deps: Deps,
  draft: TargetDraft,
): Promise<Result<void, DomainError<"invalid-targets">>> {
  const saved = await deps.store.saveTargets({ ...draft, setAt: deps.clock.now() });
  if (!saved.ok) return saved;
  const book = new StateBook(await deps.store.getTuningStates());
  const parameter = draft.kind === "effort" ? "effort-cuts" : "tier-cuts";
  book.update(parameter, draft.mode, (s) => without(s, ["pending", "drift"]));
  if (draft.kind === "effort") {
    book.update("lower-margin", draft.mode, (s) => without(s, ["rejectedMargin"]));
  }
  const cleared = await deps.store.commitTuning({ entries: [], states: book.changed() });
  if (!cleared.ok) deps.logger.warn("tuning state clear refused", { code: cleared.error.code });
  return ok(undefined);
}

export const setPolicy = (
  deps: Deps,
  p: TuningPolicy,
): Promise<Result<void, DomainError<"invalid-policy">>> => deps.store.savePolicy(p);
