import { ok, type Result, type UnitId } from "@livespec/contracts";
import { classificationOf, mergeTags, type AdvisedBuildMode } from "./classification.ts";
import { canonicalContract, checkContracts } from "./contract.ts";
import {
  bump,
  decision,
  noChange,
  refuse,
  requireActiveChange,
  withoutLock,
  type Decided,
  type FollowUp,
  type NextPlan,
  type UnitsRefusal,
} from "./decision.ts";
import type { ChangeInfo, SpecFacts } from "./facts.ts";
import { withoutStuck } from "./stuck.ts";
import type { PlannedUnit, Unit, UnitPlan } from "./unit.ts";

export type WritePlanFacts = {
  readonly changeId: Unit["changeId"];
  readonly change: ChangeInfo | undefined;
  readonly spec: SpecFacts;
  readonly advisor: ReadonlyMap<string, AdvisedBuildMode>;
  readonly digests: ReadonlyMap<string, string>;
  readonly newIds: readonly UnitId[];
  readonly baseSha: string;
};

function sameUnit(a: Unit, b: Unit): boolean {
  const ca = a.classification;
  const cb = b.classification;
  return (
    a.id === b.id &&
    a.position === b.position &&
    a.digest === b.digest &&
    a.dropped === b.dropped &&
    a.lockedDigest === b.lockedDigest &&
    a.budgetFrom === b.budgetFrom &&
    a.stuckRequestId === b.stuckRequestId &&
    canonicalContract(a.contract) === canonicalContract(b.contract) &&
    ca.difficulty === cb.difficulty &&
    ca.buildMode === cb.buildMode &&
    ca.buildModeBy === cb.buildModeBy &&
    ca.tags.length === cb.tags.length &&
    ca.tags.every((t, i) => t === cb.tags[i])
  );
}

function matchUnits(
  stored: readonly Unit[],
  planned: readonly PlannedUnit[],
  f: WritePlanFacts,
): readonly Unit[] {
  const byName = new Map(stored.map((u) => [u.name, u]));
  let fresh = 0;
  const kept = planned.map((p, position): Unit => {
    const old = byName.get(p.name);
    const id = old?.id ?? f.newIds[fresh++];
    if (id === undefined) throw new Error("decideWritePlan: not enough new unit ids");
    const digest = f.digests.get(p.name);
    if (digest === undefined) throw new Error(`decideWritePlan: no digest for unit ${p.name}`);
    return {
      id,
      changeId: f.changeId,
      name: p.name,
      version: old?.version ?? 1,
      position,
      contract: {
        covers: p.covers,
        scenarios: p.scenarios,
        files: p.files,
        depends: p.depends,
        verify: p.verify,
      },
      classification: classificationOf(p, old, f.advisor.get(p.name)),
      digest,
      ...(old?.lockedDigest === undefined ? {} : { lockedDigest: old.lockedDigest }),
      dropped: false,
      budgetFrom: old?.budgetFrom ?? 0,
      ...(old?.stuckRequestId === undefined ? {} : { stuckRequestId: old.stuckRequestId }),
    };
  });
  const names = new Set(planned.map((p) => p.name));
  const dropped = stored
    .filter((u) => !names.has(u.name))
    .map((u, i): Unit => ({ ...withoutStuck(u), position: kept.length + i, dropped: true }));
  return [...kept, ...dropped];
}

/** The refusals of a plan write that come before validating its units, in spec order. */
export function writePlanRefusal(
  plan: UnitPlan | undefined,
  change: ChangeInfo | undefined,
): Result<ChangeInfo, UnitsRefusal> {
  const active = requireActiveChange(change);
  if (!active.ok) return active;
  if (active.value.phase?.kind !== "plan") {
    return refuse("wrong-phase", "the plan is written in a phase of kind plan");
  }
  if (plan?.lock) return refuse("plan-locked", "the plan is locked");
  return active;
}

/** Write the whole plan; matched by name, dropped units restored, left-out units dropped. */
export function decideWritePlan(
  plan: UnitPlan | undefined,
  stored: readonly Unit[],
  planned: readonly PlannedUnit[],
  f: WritePlanFacts,
): Decided {
  const allowed = writePlanRefusal(plan, f.change);
  if (!allowed.ok) return allowed;
  const change = allowed.value;
  const issues = checkContracts(
    planned.map((p) => ({ name: p.name, contract: p })),
    { known: f.spec.known },
  );
  if (issues.length > 0) return refuse("invalid-plan", "the plan is invalid", { issues });

  const units = matchUnits(stored, planned, f);
  const base: NextPlan = plan ?? {
    changeId: f.changeId,
    projectId: change.projectId,
    changeName: change.name,
    version: 0,
  };
  const old = new Map(stored.map((u) => [u.id, u]));
  const followUps: FollowUp[] = units
    .filter((u) => !u.dropped)
    .map((u) => ({ kind: "start-base", unit: u.name, command: u.contract.verify }));
  return ok(
    decision({
      plan: bump(base, { baseSha: f.baseSha }),
      units: units.filter((u) => {
        const before = old.get(u.id);
        return before === undefined || !sameUnit(before, u);
      }),
      followUps,
    }),
  );
}

export type ClassifyPatch = {
  readonly difficulty?: Unit["classification"]["difficulty"];
  readonly tags?: Unit["classification"]["tags"];
  readonly buildMode?: Unit["classification"]["buildMode"];
};

/** Replace the given classification fields; a build mode edit is by `user`. */
export function decideClassify(
  plan: UnitPlan | undefined,
  units: readonly Unit[],
  name: string,
  patch: ClassifyPatch,
  f: { readonly change: ChangeInfo | undefined },
): Decided {
  const active = requireActiveChange(f.change);
  if (!active.ok) return active;
  if (plan?.lock) return refuse("plan-locked", "the plan is locked");
  const unit = units.find((u) => u.name === name && !u.dropped);
  if (!plan || !unit) return refuse("unit-not-found", `no unit "${name}" in the plan`);
  const c = unit.classification;
  const next: Unit = {
    ...unit,
    classification: {
      difficulty: patch.difficulty ?? c.difficulty,
      tags: patch.tags ? mergeTags(patch.tags, unit.contract.files) : c.tags,
      buildMode: patch.buildMode ?? c.buildMode,
      buildModeBy: patch.buildMode ? "user" : c.buildModeBy,
    },
  };
  return ok(decision({ plan: bump(plan), units: [next] }));
}

/** Lock on the first phase after plan: copy each digest to its locked digest. */
export function decideLock(
  plan: UnitPlan | undefined,
  units: readonly Unit[],
  phase: { readonly id: string; readonly iteration: number },
  at: Date,
): Decided {
  if (!plan || plan.lock) return noChange();
  const locked = units.map((u): Unit => ({ ...u, lockedDigest: u.digest }));
  return ok(
    decision({
      plan: bump(plan, { lock: { at, phaseId: phase.id, iteration: phase.iteration } }),
      units: locked.filter((u, i) => u.lockedDigest !== units[i]?.lockedDigest),
    }),
  );
}

/** A return to specify or plan unlocks; receipts and locked digests stay. */
export function decideUnlock(plan: UnitPlan | undefined): Decided {
  if (!plan?.lock) return noChange();
  return ok(decision({ plan: bump(withoutLock(plan)) }));
}
