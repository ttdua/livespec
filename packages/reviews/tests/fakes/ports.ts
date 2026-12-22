import {
  domainError,
  err,
  idOf,
  ok,
  type Async,
  type ChangeId,
  type ProjectId,
  type RequestId,
  type ShapingId,
} from "@livespec/contracts";
import type { ChangeFact } from "../../src/domain/change-fact.ts";
import type { UnitFileSet } from "../../src/domain/route.ts";
import type {
  ChangeFacts,
  ChangeHeads,
  DecisionAnswer,
  FindingDecisions,
  FixEvidence,
  FollowUpWork,
  HandoffInputs,
  ReviewLimits,
  ReviewRequests,
  ShapingFact,
  ShapingFacts,
  StuckAnswer,
  UnitFiles,
} from "../../src/server/ports.ts";

/** An unset change is unknown. */
export class FakeChangeFacts implements ChangeFacts {
  private readonly facts = new Map<ChangeId, ChangeFact>();
  ofProjectCalls = 0;
  set(fact: ChangeFact): void {
    this.facts.set(fact.id, fact);
  }
  async get(id: ChangeId) {
    return this.facts.get(id);
  }
  async ofProject(projectId: ProjectId) {
    this.ofProjectCalls += 1;
    return [...this.facts.values()].filter((f) => f.projectId === projectId);
  }
}

/** An unset head is `"head-0"`. */
export class FakeChangeHeads implements ChangeHeads {
  private readonly heads = new Map<ChangeId, string>();
  setHead(changeId: ChangeId, sha: string): void {
    this.heads.set(changeId, sha);
  }
  async head(changeId: ChangeId) {
    return this.heads.get(changeId) ?? "head-0";
  }
}

export class FakeUnitFiles implements UnitFiles {
  private readonly files = new Map<ChangeId, readonly UnitFileSet[]>();
  calls = 0;
  set(changeId: ChangeId, files: readonly UnitFileSet[]): void {
    this.files.set(changeId, files);
  }
  async of(changeId: ChangeId) {
    this.calls += 1;
    return this.files.get(changeId) ?? [];
  }
}

/** Commits are unverified and references unresolved until set. */
export class FakeFixEvidence implements FixEvidence {
  private readonly commits = new Map<string, boolean>();
  private readonly refs = new Map<string, number>();
  setCommitVerified(changeId: ChangeId, sha: string, verified: boolean): void {
    this.commits.set(`${changeId}/${sha}`, verified);
  }
  setRefVersion(projectId: ProjectId, ref: string, version: number | undefined): void {
    if (version === undefined) this.refs.delete(`${projectId}/${ref}`);
    else this.refs.set(`${projectId}/${ref}`, version);
  }
  async commitVerified(changeId: ChangeId, sha: string, _after: string) {
    return this.commits.get(`${changeId}/${sha}`) ?? false;
  }
  async refVersion(projectId: ProjectId, ref: string) {
    return this.refs.get(`${projectId}/${ref}`);
  }
}

/** Defaults to 3 rounds. */
export class FakeReviewLimits implements ReviewLimits {
  private readonly limits = new Map<ChangeId, number>();
  setReviewRounds(changeId: ChangeId, rounds: number): void {
    this.limits.set(changeId, rounds);
  }
  async reviewRounds(changeId: ChangeId) {
    return this.limits.get(changeId) ?? 3;
  }
}

type StuckReq = Parameters<ReviewRequests["raiseStuck"]>[0];

/** Raised requests are `pending` until answered. */
export class FakeReviewRequests implements ReviewRequests {
  readonly stuck: (StuckReq & { id: RequestId })[] = [];
  private readonly answers = new Map<RequestId, StuckAnswer>();
  private seq = 0;
  setAnswer(id: RequestId, answer: StuckAnswer): void {
    this.answers.set(id, answer);
  }
  async raiseStuck(req: StuckReq) {
    const known = this.stuck.find((s) => s.key === req.key);
    if (known) return known.id;
    const id = idOf("request", `stuck-${(this.seq += 1)}`);
    this.stuck.push({ ...req, id });
    return id;
  }
  async stuckAnswer(_changeId: ChangeId, id: RequestId) {
    return this.answers.get(id) ?? "pending";
  }
}

type DecisionReq = Parameters<FindingDecisions["open"]>[0];

export class FakeFindingDecisions implements FindingDecisions {
  readonly opened: (DecisionReq & { id: RequestId })[] = [];
  readonly withdrawn: { id: RequestId; reason: string }[] = [];
  private readonly answers = new Map<RequestId, DecisionAnswer>();
  private refusal: string | undefined;
  private seq = 0;
  setAnswer(id: RequestId, answer: DecisionAnswer): void {
    this.answers.set(id, answer);
  }
  /** A message makes `open` refuse with `invalid-request`; `undefined` accepts again. */
  setRefusal(message: string | undefined): void {
    this.refusal = message;
  }
  async open(req: DecisionReq): Async<RequestId, "invalid-request"> {
    const known = this.opened.find((o) => o.key === req.key);
    if (known) return ok(known.id);
    if (this.refusal !== undefined) return err(domainError("invalid-request", this.refusal));
    const id = idOf("request", `decision-${(this.seq += 1)}`);
    this.opened.push({ ...req, id });
    return ok(id);
  }
  async withdraw(id: RequestId, reason: string) {
    this.withdrawn.push({ id, reason });
    this.answers.set(id, "withdrawn");
  }
  async answered(ids: readonly RequestId[]) {
    const out = new Map<RequestId, DecisionAnswer>();
    for (const id of ids) {
      const answer = this.answers.get(id);
      if (answer !== undefined) out.set(id, answer);
    }
    return out;
  }
}

type ChangeReq = Parameters<FollowUpWork["createChange"]>[0];
type ShapingReq = Parameters<FollowUpWork["openShaping"]>[0];
type FollowUpFailure = "unavailable" | "invalid";

export class FakeFollowUpWork implements FollowUpWork {
  readonly changes: (ChangeReq & { id: ChangeId })[] = [];
  readonly shapings: (ShapingReq & { id: ShapingId })[] = [];
  private failure: FollowUpFailure | undefined;
  private seq = 0;
  /** Makes both creators fail with `code`; `undefined` lets them succeed again. */
  setFailure(code: FollowUpFailure | undefined): void {
    this.failure = code;
  }
  async createChange(req: ChangeReq): Async<ChangeId, FollowUpFailure> {
    const known = this.changes.find((c) => c.key === req.key);
    if (known) return ok(known.id);
    if (this.failure !== undefined) return err(domainError(this.failure, "follow-up failed"));
    const id = idOf("change", `follow-${(this.seq += 1)}`);
    this.changes.push({ ...req, id });
    return ok(id);
  }
  async openShaping(req: ShapingReq): Async<ShapingId, FollowUpFailure> {
    const known = this.shapings.find((s) => s.key === req.key);
    if (known) return ok(known.id);
    if (this.failure !== undefined) return err(domainError(this.failure, "follow-up failed"));
    const id = idOf("shaping", `follow-${(this.seq += 1)}`);
    this.shapings.push({ ...req, id });
    return ok(id);
  }
}

export class FakeShapingFacts implements ShapingFacts {
  private readonly shapings = new Map<ProjectId, ShapingFact[]>();
  ofProjectCalls = 0;
  set(projectId: ProjectId, shapings: ShapingFact[]): void {
    this.shapings.set(projectId, shapings);
  }
  async ofProject(projectId: ProjectId) {
    this.ofProjectCalls += 1;
    return this.shapings.get(projectId) ?? [];
  }
}

type HandoffReq = Parameters<HandoffInputs["enqueue"]>[0];

/** Context Inputs are not delivered until set. */
export class FakeHandoffInputs implements HandoffInputs {
  readonly enqueued: HandoffReq[] = [];
  private readonly delivered = new Set<ChangeId>();
  private failing = false;
  setContextDelivered(changeId: ChangeId, delivered: boolean): void {
    if (delivered) this.delivered.add(changeId);
    else this.delivered.delete(changeId);
  }
  /** Makes `enqueue` throw. */
  setFailing(failing: boolean): void {
    this.failing = failing;
  }
  async contextDelivered(changeId: ChangeId) {
    return this.delivered.has(changeId);
  }
  async enqueue(req: HandoffReq) {
    if (this.failing) throw new Error("handoff enqueue failed");
    if (this.enqueued.some((e) => e.key === req.key)) return;
    this.enqueued.push(req);
  }
}
