import {
  ok,
  type CommitInfo,
  type DomainEvent,
  type EventId,
  type Result,
  type SessionId,
} from "@livespec/contracts";
import {
  bump,
  decision,
  refuse,
  requireActiveChange,
  type Decided,
  type UnitsRefusal,
} from "./decision.ts";
import type { ChangeInfo } from "./facts.ts";
import {
  deriveStatus,
  hasMergedFinish,
  lastSeq,
  latestFinish,
  nextRound,
  type ReviewFacts,
} from "./status.ts";
import type { Receipt, Unit, UnitPlan, UnitStatusView, VerifyResult } from "./unit.ts";

export const TRAILER_KEY = "Livespec-Unit";
export const expectedTrailer = (changeName: string, unitName: string): string =>
  `${TRAILER_KEY}: ${changeName}/${unitName}`;

/** State every start and finish decision reads. */
export type UnitState = {
  readonly change: ChangeInfo | undefined;
  readonly plan: UnitPlan | undefined;
  readonly unit: Unit | undefined;
  readonly receipts: readonly Receipt[];
  readonly status: UnitStatusView | undefined;
  readonly depsDone: boolean;
  readonly review?: ReviewFacts;
};

export type StartFacts = UnitState & {
  /** Known after the unit worktree is opened; absent in the pre-effect check. */
  readonly clean?: boolean;
};

const startShaOf = (receipts: readonly Receipt[]): string | undefined =>
  receipts.findLast((r) => r.kind === "start")?.sha;

/** Refusals shared by start and finish, up to `unit-dropped`. */
function commonRefusal(s: UnitState): UnitsRefusal | undefined {
  const active = requireActiveChange(s.change);
  if (!active.ok) return active.error;
  const change = active.value;
  const refusal = (r: Result<never, UnitsRefusal>) => (r.ok ? undefined : r.error);
  if (change.phase?.kind !== "build") {
    return refusal(refuse("wrong-phase", "units start and finish in a phase of kind build"));
  }
  if (!s.plan?.lock) return refusal(refuse("plan-not-locked", "the plan is not locked"));
  if (!s.unit) return refusal(refuse("unit-not-found", "the unit does not exist"));
  if (s.unit.dropped) return refusal(refuse("unit-dropped", "the unit is dropped"));
  return undefined;
}

/** The first refusal of a start in spec order, or none. `clean` adds `dirty-worktree`. */
export function startRefusal(f: StartFacts): UnitsRefusal | undefined {
  const common = commonRefusal(f);
  if (common) return common;
  const status = f.status?.status;
  const refusal = (r: Result<never, UnitsRefusal>) => (r.ok ? undefined : r.error);
  if (status === "done") return refusal(refuse("unit-done", "the unit is done"));
  if (status === "running") return refusal(refuse("unit-running", "the unit is running"));
  if (status === "stuck") return refusal(refuse("unit-stuck", "the unit used its budget"));
  if (!f.depsDone) return refusal(refuse("unit-blocked", "a dependency is not done"));
  if (f.clean === false) {
    return refusal(refuse("dirty-worktree", "the unit worktree has uncommitted changes"));
  }
  return undefined;
}

export type Ctx = {
  readonly now: Date;
  readonly eventId: () => EventId;
  readonly actor: Receipt["actor"];
  readonly sessionId?: SessionId;
};

const withSession = (ctx: Ctx) => (ctx.sessionId ? { sessionId: ctx.sessionId } : {});

const isFirstStart = (unit: Unit, receipts: readonly Receipt[]): boolean =>
  !receipts.some((r) => r.kind === "start" && r.digest === unit.digest);

/** Record a start receipt from the run at the unit worktree head. */
export function decideStart(
  f: StartFacts & { readonly head: string; readonly run: VerifyResult },
  ctx: Ctx,
): Decided {
  const refused = startRefusal(f);
  if (refused) return { ok: false, error: refused };
  const { plan, unit } = f;
  if (!plan || !unit) throw new Error("decideStart: refused above");
  if (f.run.outcome === "cannot-run") {
    return refuse("verify-cannot-run", f.run.reason ?? "Verify could not run");
  }
  if (f.run.outcome === "green" && isFirstStart(unit, f.receipts)) {
    return refuse("green-at-start", "the first start must be red");
  }
  const receipt: Receipt = {
    unitId: unit.id,
    seq: lastSeq(f.receipts) + 1,
    kind: "start",
    digest: unit.digest,
    sha: f.head,
    run: f.run,
    outcome: f.run.outcome,
    ...withSession(ctx),
    actor: ctx.actor,
    at: ctx.now,
  };
  return ok(decision({ plan: bump(plan), receipts: [receipt] }));
}

export type FinishFacts = UnitState & {
  readonly unitClean: boolean;
  readonly changeClean: boolean;
  readonly head: string;
  /** First-parent commits from the start sha to the head, oldest first. */
  readonly commits: readonly CommitInfo[];
};

const shortSha = (sha: string): string => sha.slice(0, 7);

function trailerIssues(f: FinishFacts, expected: string) {
  const want = expected.slice(TRAILER_KEY.length + 2);
  return f.commits
    .filter((c) => c.parents.length < 2)
    .flatMap((c) => {
      const trailers = c.trailers.filter((t) => t.key === TRAILER_KEY);
      if (trailers.some((t) => t.value === want)) return [];
      const found = trailers[0]?.value;
      return [{ sha: shortSha(c.sha), ...(found === undefined ? {} : { found }) }];
    });
}

/** Finish refusals decided by stored state alone, in spec order, before the worktree checks. */
export function finishStateRefusal(s: UnitState): UnitsRefusal | undefined {
  const common = commonRefusal(s);
  if (common) return common;
  const status = s.status?.status;
  const refusal = (r: Result<never, UnitsRefusal>) => (r.ok ? undefined : r.error);
  if (status === "stuck") return refusal(refuse("unit-stuck", "the unit used its budget"));
  if (status !== "running") {
    return refusal(refuse("unit-not-running", "the unit has no open round"));
  }
  return undefined;
}

/** The latest finish merged `head` for this contract, and its change run could not run. */
function onlyChangeRunMissing(unit: Unit, receipts: readonly Receipt[], head: string): boolean {
  const last = latestFinish(receipts);
  return (
    last?.sha === head &&
    last.digest === unit.digest &&
    last.merge !== undefined &&
    "sha" in last.merge &&
    last.changeRun?.outcome === "cannot-run"
  );
}

/** A green finish merged this contract and no finding of the unit is open. */
function nothingLeftToFix(f: UnitState, unit: Unit): boolean {
  return hasMergedFinish(unit, f.receipts) && (f.review?.openFindings ?? 0) === 0;
}

/** The head is still the start sha, more than evidence is missing and something is left to fix. */
function addsNothing(f: UnitState, unit: Unit, head: string): boolean {
  return (
    head === startShaOf(f.receipts) &&
    !onlyChangeRunMissing(unit, f.receipts, head) &&
    !nothingLeftToFix(f, unit)
  );
}

/** Refusals of a finish before any Verify run, in spec order; ok with the unit's own commits. */
export function checkFinish(f: FinishFacts): Result<{ commits: readonly string[] }, UnitsRefusal> {
  const refused = finishStateRefusal(f);
  if (refused) return { ok: false, error: refused };
  const { unit, plan } = f;
  if (!unit || !plan) throw new Error("checkFinish: refused above");
  if (!f.unitClean || !f.changeClean) {
    return refuse("dirty-worktree", "a worktree has uncommitted changes");
  }
  if (addsNothing(f, unit, f.head)) return refuse("no-commits", "the unit has no new commit");
  const expected = expectedTrailer(plan.changeName, unit.name);
  const missing = trailerIssues(f, expected);
  if (missing.length > 0) {
    return refuse("missing-trailer", `commits without the trailer ${expected}`, {
      commits: missing,
      expected,
    });
  }
  return ok({
    commits: f.commits.filter((c) => c.parents.length < 2).map((c) => c.sha),
  });
}

/** Green only when the unit run, the merge and the change run all passed. */
export function finishOutcome(
  unitRun: VerifyResult,
  merge: Receipt["merge"] | undefined,
  changeRun: VerifyResult | undefined,
): "green" | "red" {
  if (unitRun.outcome !== "green") return "red";
  if (!merge || !("sha" in merge)) return "red";
  return changeRun?.outcome === "green" ? "green" : "red";
}

export type FinishResults = {
  readonly head: string;
  readonly commits: readonly string[];
  readonly unitRun: VerifyResult;
  readonly merge?: Receipt["merge"];
  readonly changeRun?: VerifyResult;
};

/**
 * Record a finish receipt. A cannot-run unit run is refused and counts no round; a cannot-run
 * change run comes after a real merge, so it is a red round. A finish that merged nothing and
 * adds no commit while a finding of the unit is open is refused with `no-commits`.
 */
export function decideFinish(f: UnitState & FinishResults, ctx: Ctx): Decided {
  const { plan, unit } = f;
  if (!plan || !unit) return refuse("unit-not-found", "the unit does not exist");
  if (f.unitRun.outcome === "cannot-run") {
    return refuse("verify-cannot-run", f.unitRun.reason ?? "Verify could not run");
  }
  const mergedNow = f.merge !== undefined && "sha" in f.merge && !f.merge.skipped;
  if (!mergedNow && addsNothing(f, unit, f.head)) {
    return refuse("no-commits", "the unit has no new commit and a finding of it is open");
  }
  const outcome = finishOutcome(f.unitRun, f.merge, f.changeRun);
  const round = nextRound(unit, f.receipts);
  const receipt: Receipt = {
    unitId: unit.id,
    seq: lastSeq(f.receipts) + 1,
    kind: "finish",
    digest: unit.digest,
    sha: f.head,
    run: f.unitRun,
    round,
    outcome,
    commits: f.commits,
    ...(f.merge ? { merge: f.merge } : {}),
    ...(f.changeRun ? { changeRun: f.changeRun } : {}),
    ...withSession(ctx),
    actor: ctx.actor,
    at: ctx.now,
  };
  const event: DomainEvent = {
    id: ctx.eventId(),
    type: "unit.attempt-finished",
    occurredAt: ctx.now,
    projectId: plan.projectId,
    payload: { changeId: plan.changeId, unitId: unit.id, round, outcome },
  };
  return ok(
    decision({
      plan: bump(plan),
      receipts: [receipt],
      events: [event],
      ...stuckAfter(f, unit, receipt),
    }),
  );
}

/** The Stuck request the unit needs when a red receipt used the last round. */
function stuckAfter(f: UnitState & FinishResults, unit: Unit, receipt: Receipt) {
  if (receipt.outcome !== "red") return {};
  const budget = f.status?.budget ?? 0;
  const after = deriveStatus(unit, [...f.receipts, receipt], {
    locked: true,
    depsDone: true,
    budget,
    ...(f.review ? { review: f.review } : {}),
  });
  return after.status === "stuck" ? { stuck: { unitId: unit.id, rounds: budget } } : {};
}
