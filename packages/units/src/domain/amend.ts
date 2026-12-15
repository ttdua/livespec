import { ok, type Difficulty, type RequestId, type UnitId } from "@livespec/contracts";
import { classificationOf, type AdvisedBuildMode } from "./classification.ts";
import { checkContracts } from "./contract.ts";
import { bump, decision, noChange, refuse, requireActiveChange, type Decided } from "./decision.ts";
import type { ChangeInfo, SpecFacts } from "./facts.ts";
import { withoutStuck } from "./stuck.ts";
import type { Amendment, ContractIssue, Unit, UnitContract, UnitPlan } from "./unit.ts";

export type AmendmentRequest = {
  readonly op: Amendment["op"];
  readonly unitName: string;
  readonly contract?: UnitContract;
  readonly difficulty?: Difficulty;
  readonly reason: string;
};

export type AmendmentFacts = {
  readonly change: ChangeInfo | undefined;
  readonly plan: UnitPlan | undefined;
  readonly units: readonly Unit[];
  readonly doneNames: ReadonlySet<string>;
  readonly amendments: readonly Amendment[];
  readonly spec: SpecFacts;
};

const bad = (message: string, path = "unitName") =>
  refuse("invalid-amendment", message, { issues: [{ path, message }] });

function pendingFor(f: AmendmentFacts, name: string): boolean {
  return f.amendments.some((a) => a.state === "pending" && a.unitName === name);
}

/** The plan as it would be after the amendment, in plan order. */
function resulting(f: Pick<AmendmentFacts, "units">, r: AmendmentRequest) {
  const live = f.units.filter((u) => !u.dropped && !(r.op === "drop" && u.name === r.unitName));
  const named = live.map((u) =>
    r.op === "edit" && u.name === r.unitName && r.contract
      ? { name: u.name, contract: r.contract }
      : { name: u.name, contract: u.contract },
  );
  return r.op === "add" && r.contract
    ? [...named, { name: r.unitName, contract: r.contract }]
    : named;
}

function shapeRefusal(f: Pick<AmendmentFacts, "units" | "doneNames">, r: AmendmentRequest) {
  const existing = f.units.find((u) => u.name === r.unitName);
  if (r.op === "add" && existing) return bad(`a unit named "${r.unitName}" exists`);
  if (r.op !== "add" && (!existing || existing.dropped)) {
    return bad(`no unit "${r.unitName}" in the plan`);
  }
  if (r.op !== "drop" && !r.contract) return bad("the amendment needs a contract", "contract");
  if (r.op === "drop" && f.doneNames.has(r.unitName)) return bad("a done unit cannot be dropped");
  if (r.op === "drop") {
    const dependent = f.units.find(
      (u) => !u.dropped && u.name !== r.unitName && u.contract.depends.includes(r.unitName),
    );
    if (dependent) return bad(`unit "${dependent.name}" depends on "${r.unitName}"`);
  }
  return undefined;
}

/** Refusals of an amendment request; ok when the request may open. */
export function checkAmendment(f: AmendmentFacts, r: AmendmentRequest): Decided {
  const active = requireActiveChange(f.change);
  if (!active.ok) return active;
  if (!f.plan?.lock) return refuse("plan-not-locked", "the plan is not locked");
  if (!active.value.pastPlan) {
    return refuse("wrong-phase", "amendments are requested in a phase after plan");
  }
  if (pendingFor(f, r.unitName)) return bad(`an amendment of "${r.unitName}" is pending`);
  const shape = shapeRefusal(f, r);
  if (shape) return shape;
  const issues: readonly ContractIssue[] = checkContracts(resulting(f, r), { known: f.spec.known });
  return issues.length > 0
    ? refuse("invalid-amendment", "the resulting plan is invalid", { issues })
    : noChange();
}

/** Store the pending amendment keyed by the request the service opened. */
export function decideRequestAmendment(
  f: AmendmentFacts,
  r: AmendmentRequest,
  ids: { readonly amendmentId: string; readonly requestId: RequestId },
): Decided {
  const checked = checkAmendment(f, r);
  if (!checked.ok) return checked;
  const { plan } = f;
  if (!plan) return refuse("plan-not-locked", "the plan is not locked");
  const amendment: Amendment = {
    id: ids.amendmentId,
    changeId: plan.changeId,
    unitName: r.unitName,
    op: r.op,
    ...(r.contract ? { contract: r.contract } : {}),
    ...(r.difficulty ? { difficulty: r.difficulty } : {}),
    reason: r.reason,
    requestId: ids.requestId,
    state: "pending",
  };
  return ok(decision({ plan: bump(plan), amendments: [amendment] }));
}

export type ApplyFacts = {
  readonly plan: UnitPlan | undefined;
  readonly units: readonly Unit[];
  /** Current state at apply time: the amendment is validated again. */
  readonly doneNames: ReadonlySet<string>;
  readonly known: SpecFacts["known"];
  /** Digest of the amendment's contract, computed by the caller. */
  readonly digest?: string;
  readonly newId?: UnitId;
  readonly advised?: AdvisedBuildMode;
  /** The edited unit is stuck: its budget restarts from this finish seq, its Stuck id cleared. */
  readonly restartFrom?: number;
};

function applied(f: ApplyFacts, a: Amendment): Unit | undefined {
  const existing = f.units.find((u) => u.name === a.unitName);
  if (a.op === "drop") return existing && { ...existing, dropped: true };
  if (!a.contract || f.digest === undefined) return undefined;
  const contract = a.contract;
  if (a.op === "edit") {
    if (!existing) return undefined;
    const edited = { ...existing, contract, digest: f.digest, lockedDigest: f.digest };
    return f.restartFrom === undefined
      ? edited
      : { ...withoutStuck(edited), budgetFrom: f.restartFrom };
  }
  if (!f.newId || !f.plan) return undefined;
  const planned = {
    name: a.unitName,
    difficulty: a.difficulty ?? "medium",
    ...contract,
  };
  return {
    id: f.newId,
    changeId: a.changeId,
    name: a.unitName,
    position: f.units.length,
    contract,
    classification: classificationOf(planned, undefined, f.advised),
    digest: f.digest,
    lockedDigest: f.digest,
    dropped: false,
    budgetFrom: 0,
  };
}

/** The shape and contract rules fail against the plan as it is now. */
function staleAtApply(f: ApplyFacts, a: Amendment): boolean {
  const asked: AmendmentRequest = {
    op: a.op,
    unitName: a.unitName,
    reason: a.reason,
    ...(a.contract ? { contract: a.contract } : {}),
  };
  const now = { units: f.units, doneNames: f.doneNames };
  if (shapeRefusal(now, asked)) return true;
  return checkContracts(resulting(now, asked), { known: f.known }).length > 0;
}

/** Apply on `approve`; any other answer or a withdrawal records `rejected`. */
export function decideApplyAmendment(
  amendment: Amendment,
  answer: "approve" | "reject" | "withdrawn",
  f: ApplyFacts,
): Decided {
  if (amendment.state !== "pending" || !f.plan) return noChange();
  if (answer !== "approve") {
    return ok(decision({ plan: bump(f.plan), amendments: [{ ...amendment, state: "rejected" }] }));
  }
  if (staleAtApply(f, amendment)) {
    return ok(decision({ plan: bump(f.plan), amendments: [{ ...amendment, state: "rejected" }] }));
  }
  const unit = applied(f, amendment);
  if (!unit) return refuse("invalid-amendment", "the amendment cannot be applied");
  return ok(
    decision({
      plan: bump(f.plan),
      units: [unit],
      amendments: [{ ...amendment, state: "applied" }],
    }),
  );
}
