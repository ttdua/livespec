import {
  domainError,
  err,
  idOf,
  ok,
  type Async,
  type ChangeId,
  type Clock,
  type CommitInfo,
  type RequestId,
} from "@livespec/contracts";
import { transact } from "@livespec/store";
import type { Kysely } from "kysely";
import type { UnitsDb } from "../../src/server/deps.ts";
import type { ChangeInfo, SpecFacts } from "../../src/domain/facts.ts";
import type { VerifyResult } from "../../src/domain/unit.ts";
import type {
  BaseRunReports,
  BuildModeAdvisor,
  ChangeFacts,
  ChangeSpec,
  PlanGates,
  PlanGuard,
  PlanLimits,
  RequestAnswers,
  RequestOutcome,
  UnitRequestOpener,
  UnitRequests,
  UnitReviews,
  UnitsUnit,
  UnitWorkspace,
  VerifyRunListing,
  VerifyRuns,
  VerifyTarget,
} from "../../src/server/ports.ts";

const NO_SPEC: SpecFacts = { hasDelta: false, known: new Map(), delta: [], capabilities: 0 };

/** Records the messages sent; `failNext` makes one send reject. */
export class FakeBaseRunReports implements BaseRunReports {
  readonly sent: Parameters<BaseRunReports["send"]>[0][] = [];
  private failing = false;
  failNext(): void {
    this.failing = true;
  }
  async send(req: Parameters<BaseRunReports["send"]>[0]) {
    if (this.failing) {
      this.failing = false;
      throw new Error("input not stored");
    }
    this.sent.push(req);
  }
}

/** An unset change is unknown (`get` returns undefined). */
export class FakeChangeFacts implements ChangeFacts {
  private readonly facts = new Map<ChangeId, ChangeInfo>();
  set(changeId: ChangeId, info: ChangeInfo): void {
    this.facts.set(changeId, info);
  }
  async get(changeId: ChangeId) {
    return this.facts.get(changeId);
  }
}

export class FakeChangeSpec implements ChangeSpec {
  private readonly specs = new Map<ChangeId, SpecFacts>();
  set(changeId: ChangeId, spec: SpecFacts): void {
    this.specs.set(changeId, spec);
  }
  async of(changeId: ChangeId) {
    return this.specs.get(changeId) ?? NO_SPEC;
  }
}

type Limits = Awaited<ReturnType<PlanLimits["of"]>>;

/** Defaults to the product limits: 5 fix rounds, 8 units, 3 capabilities. */
export class FakePlanLimits implements PlanLimits {
  private readonly limits = new Map<ChangeId, Limits>();
  set(changeId: ChangeId, limits: Limits): void {
    this.limits.set(changeId, limits);
  }
  async of(changeId: ChangeId) {
    return this.limits.get(changeId) ?? { fixRounds: 5, maxUnits: 8, maxCapabilities: 3 };
  }
}

/** Nothing is approved unless set. */
export class FakePlanGates implements PlanGates {
  private readonly approvals = new Set<string>();
  private static key = (c: ChangeId, p: string, i: number) => `${c}|${p}|${i}`;
  approve(changeId: ChangeId, phaseId: string, iteration: number): void {
    this.approvals.add(FakePlanGates.key(changeId, phaseId, iteration));
  }
  async approved(changeId: ChangeId, phaseId: string, iteration: number) {
    return this.approvals.has(FakePlanGates.key(changeId, phaseId, iteration));
  }
}

type Failing = ReturnType<typeof workspaceFailed>;
const workspaceFailed = (message: string) => domainError("workspace-failed", message);

/** Per-unit head, clean flag, scripted commits, merge result and ancestry; logs every call. */
export class FakeUnitWorkspace implements UnitWorkspace {
  readonly calls: string[] = [];
  private readonly heads = new Map<string, string>();
  private readonly dirty = new Set<string>();
  private readonly commitLists = new Map<string, readonly CommitInfo[]>();
  private readonly merges = new Map<string, { sha: string } | { conflict: readonly string[] }>();
  private readonly ancestors = new Set<string>();
  private failing: Failing | undefined;
  private change = "change-head";

  private static key = (changeId: ChangeId, unit: string) => `${changeId}|${unit}`;

  setHead(changeId: ChangeId, unit: string, head: string): void {
    this.heads.set(FakeUnitWorkspace.key(changeId, unit), head);
  }
  setClean(changeId: ChangeId, unit: string, clean: boolean): void {
    const key = FakeUnitWorkspace.key(changeId, unit);
    if (clean) this.dirty.delete(key);
    else this.dirty.add(key);
  }
  setCommits(changeId: ChangeId, unit: string, commits: readonly CommitInfo[]): void {
    this.commitLists.set(FakeUnitWorkspace.key(changeId, unit), commits);
  }
  setMerge(
    changeId: ChangeId,
    unit: string,
    outcome: { sha: string } | { conflict: readonly string[] },
  ): void {
    this.merges.set(FakeUnitWorkspace.key(changeId, unit), outcome);
  }
  setAncestor(sha: string, isAncestor: boolean): void {
    if (isAncestor) this.ancestors.add(sha);
    else this.ancestors.delete(sha);
  }
  setChangeHead(head: string): void {
    this.change = head;
  }
  failWith(message: string | undefined): void {
    this.failing = message === undefined ? undefined : workspaceFailed(message);
  }

  private headOf(changeId: ChangeId, unit: string) {
    return this.heads.get(FakeUnitWorkspace.key(changeId, unit)) ?? "unit-head";
  }
  async open(changeId: ChangeId, unit: string): Async<{ head: string }, "workspace-failed"> {
    this.calls.push(`open ${unit}`);
    return this.failing ? err(this.failing) : ok({ head: this.headOf(changeId, unit) });
  }
  async status(
    changeId: ChangeId,
    unit?: string,
  ): Async<{ clean: boolean; head: string }, "workspace-failed"> {
    this.calls.push(`status ${unit ?? ""}`.trimEnd());
    if (this.failing) return err(this.failing);
    if (unit === undefined) return ok({ clean: true, head: this.change });
    const clean = !this.dirty.has(FakeUnitWorkspace.key(changeId, unit));
    return ok({ clean, head: this.headOf(changeId, unit) });
  }
  async commits(
    changeId: ChangeId,
    unit: string,
    fromSha: string,
  ): Async<readonly CommitInfo[], "workspace-failed"> {
    this.calls.push(`commits ${unit} ${fromSha}`);
    if (this.failing) return err(this.failing);
    return ok(this.commitLists.get(FakeUnitWorkspace.key(changeId, unit)) ?? []);
  }
  async merge(
    changeId: ChangeId,
    unit: string,
  ): Async<{ sha: string } | { conflict: readonly string[] }, "workspace-failed"> {
    this.calls.push(`merge ${unit}`);
    if (this.failing) return err(this.failing);
    return ok(this.merges.get(FakeUnitWorkspace.key(changeId, unit)) ?? { sha: "merge-sha" });
  }
  async isAncestor(_changeId: ChangeId, sha: string): Async<boolean, "workspace-failed"> {
    this.calls.push(`isAncestor ${sha}`);
    return this.failing ? err(this.failing) : ok(this.ancestors.has(sha));
  }
  async remove(_changeId: ChangeId, unit: string): Promise<void> {
    this.calls.push(`remove ${unit}`);
  }
  async changeHead(): Async<string, "workspace-failed"> {
    this.calls.push("changeHead");
    return this.failing ? err(this.failing) : ok(this.change);
  }
}

export type VerifyCall = {
  kind: "run" | "startBase";
  target?: VerifyTarget;
  unit?: string;
  command: string;
};

/** Scripted results per target; unscripted runs are green. */
export class FakeVerifyRuns implements VerifyRuns {
  readonly calls: VerifyCall[] = [];
  private readonly scripts = new Map<string, VerifyResult[]>();
  private readonly listings = new Map<ChangeId, readonly VerifyRunListing[]>();
  private seq = 0;

  private static key = (t: VerifyTarget) => (t.kind === "unit" ? `unit:${t.unit}` : "change");

  /** Results are consumed in order; the last one repeats. */
  script(target: VerifyTarget, ...results: readonly VerifyResult[]): void {
    this.scripts.set(FakeVerifyRuns.key(target), [...results]);
  }
  setList(changeId: ChangeId, runs: readonly VerifyRunListing[]): void {
    this.listings.set(changeId, runs);
  }
  async run(req: { target: VerifyTarget; command: string }): Promise<VerifyResult> {
    this.calls.push({ kind: "run", target: req.target, command: req.command });
    const queue = this.scripts.get(FakeVerifyRuns.key(req.target));
    const next = queue && queue.length > 1 ? queue.shift() : queue?.[0];
    this.seq += 1;
    return (
      next ?? {
        runId: idOf("verify-run", `fake-run-${this.seq}`),
        outcome: "green",
        outputTail: "",
      }
    );
  }
  async startBase(req: Parameters<VerifyRuns["startBase"]>[0]): Promise<void> {
    this.calls.push({ kind: "startBase", unit: req.unit, command: req.command });
  }
  async list(changeId: ChangeId) {
    return this.listings.get(changeId) ?? [];
  }
}

type Advice = Awaited<ReturnType<BuildModeAdvisor["decide"]>>;

/** Answers `rules`/`inline` unless set; logs calls. */
export class FakeBuildModeAdvisor implements BuildModeAdvisor {
  readonly calls: Parameters<BuildModeAdvisor["decide"]>[0][] = [];
  private advice: Advice = { buildMode: "inline", source: "rules" };
  set(advice: Advice): void {
    this.advice = advice;
  }
  async decide(req: Parameters<BuildModeAdvisor["decide"]>[0]) {
    this.calls.push(req);
    return this.advice;
  }
}

type AmendmentReq = Parameters<UnitRequestOpener["openAmendment"]>[0];
type StuckReq = Parameters<UnitRequestOpener["raiseStuck"]>[0];

/**
 * Records opened amendments, raised Stuck requests (both idempotent by key) and withdrawals. `transact`
 * runs a real transaction and drops what it recorded when the work throws.
 */
export class FakeUnitRequests implements UnitRequests {
  readonly amendments: (AmendmentReq & { id: RequestId })[] = [];
  readonly stuck: (StuckReq & { id: RequestId })[] = [];
  readonly withdrawn: { id: RequestId; reason: string }[] = [];
  /** What the `PlanGuard` of a transaction answers; `writable` when unset. */
  readonly guardState = new Map<ChangeId, Awaited<ReturnType<PlanGuard["state"]>>>();
  private refuse: string | undefined;
  private seq = 0;

  constructor(
    private readonly db: Kysely<UnitsDb>,
    private readonly clock: Clock,
  ) {}

  transact<T>(work: (unit: UnitsUnit, open: UnitRequestOpener, guard: PlanGuard) => Promise<T>) {
    const guard: PlanGuard = {
      state: async (changeId) => this.guardState.get(changeId) ?? "writable",
    };
    const open: UnitRequestOpener = {
      openAmendment: (req) => this.openAmendment(req),
      raiseStuck: (req) => this.raiseStuck(req),
      withdrawStuck: (id, reason) => this.withdrawStuck(id, reason),
    };
    return transact(this.db, this.clock, async (unit: UnitsUnit) => {
      const kept = {
        amendments: this.amendments.length,
        stuck: this.stuck.length,
        withdrawn: this.withdrawn.length,
      };
      try {
        return await work(unit, open, guard);
      } catch (error) {
        this.amendments.length = kept.amendments;
        this.stuck.length = kept.stuck;
        this.withdrawn.length = kept.withdrawn;
        throw error;
      }
    });
  }

  refuseAmendments(message: string | undefined): void {
    this.refuse = message;
  }
  async openAmendment(req: AmendmentReq): Async<RequestId, "invalid-request"> {
    const known = this.amendments.find((a) => a.key === req.key);
    if (known) return ok(known.id);
    if (this.refuse !== undefined) return err(domainError("invalid-request", this.refuse));
    const id = idOf("request", `amend-${(this.seq += 1)}`);
    this.amendments.push({ ...req, id });
    return ok(id);
  }
  async raiseStuck(req: StuckReq): Promise<RequestId> {
    const known = this.stuck.find((s) => s.key === req.key);
    if (known) return known.id;
    const id = idOf("request", `stuck-${(this.seq += 1)}`);
    this.stuck.push({ ...req, id });
    return id;
  }
  async withdrawStuck(id: RequestId, reason: string): Promise<void> {
    this.withdrawn.push({ id, reason });
  }
}

/**
 * Every request is open until `answer` or `withdraw` ends it; those in `unreadable` are reported
 * as unread. Logs each `outcomes` call.
 */
export class FakeRequestAnswers implements RequestAnswers {
  readonly calls: (readonly RequestId[])[] = [];
  readonly unreadable = new Set<RequestId>();
  private readonly ended = new Map<RequestId, RequestOutcome>();
  answer(id: RequestId, optionId: string): void {
    this.ended.set(id, { kind: "answered", optionId });
  }
  withdraw(id: RequestId): void {
    this.ended.set(id, { kind: "withdrawn" });
  }
  async outcomes(ids: readonly RequestId[]) {
    this.calls.push(ids);
    const unread = ids
      .filter((id) => this.unreadable.has(id))
      .map((requestId) => ({ requestId, error: new Error("unreadable") }));
    const ended = new Map(
      [...this.ended].filter(([id]) => ids.includes(id) && !this.unreadable.has(id)),
    );
    return { ended, unread };
  }
}

type UnitReviewMap = Awaited<ReturnType<UnitReviews["ofChange"]>>;

/** An absent unit means no review ran. */
export class FakeUnitReviews implements UnitReviews {
  private readonly reviews = new Map<ChangeId, UnitReviewMap>();
  set(changeId: ChangeId, reviews: UnitReviewMap): void {
    this.reviews.set(changeId, reviews);
  }
  async ofChange(changeId: ChangeId): Promise<UnitReviewMap> {
    return this.reviews.get(changeId) ?? new Map();
  }
}
