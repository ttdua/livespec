import {
  domainError,
  err,
  idOf,
  ok,
  type ChangeId,
  type Clock,
  type ProjectId,
  type RequestId,
  type SessionId,
} from "@livespec/contracts";
import { transact, type OutboxTables } from "@livespec/store";
import type { Kysely } from "kysely";
import type { ExitIssue, Flow, PackPin, StatusReason } from "../../src/domain/change.ts";
import type { LatestStuck } from "../../src/domain/return.ts";
import type { ChangesTables } from "../../src/store/schema.ts";
import type {
  BoundGates,
  BoundPorts,
  ChangeClosing,
  ChangeUnit,
  ChangeUnits,
  GateStatus,
  IncomingFinding,
  IncomingFindings,
  InputSink,
  MainSessions,
  PackFlows,
  PhaseEntries,
  PhaseExitCheck,
  PlanRevisions,
  ProjectRuleValues,
  ProjectRules,
  SpecDeltas,
  StatusSignalSource,
  StuckRaiser,
  StuckRequests,
} from "../../src/server/ports.ts";

export class FakePackFlows implements PackFlows {
  private readonly pins = new Map<ProjectId, PackPin>();
  private readonly flows = new Map<string, Flow>();

  setPin(projectId: ProjectId, pin: PackPin): void {
    this.pins.set(projectId, pin);
  }
  setFlow(versionId: string, flow: Flow): void {
    this.flows.set(versionId, flow);
  }
  async pin(projectId: ProjectId) {
    const pin = this.pins.get(projectId);
    return pin === undefined
      ? err(domainError("pack-not-installed", `no pack installed for ${projectId}`))
      : ok(pin);
  }
  async flow(versionId: string) {
    return this.flows.get(versionId);
  }
}

export class FakeProjectRules implements ProjectRules {
  private readonly values = new Map<ProjectId, ProjectRuleValues>();
  set(projectId: ProjectId, rules: ProjectRuleValues): void {
    this.values.set(projectId, rules);
  }
  async rules(projectId: ProjectId) {
    return this.values.get(projectId);
  }
}

export class FakeSpecDeltas implements SpecDeltas {
  private readonly present = new Set<ChangeId>();
  add(changeId: ChangeId): void {
    this.present.add(changeId);
  }
  remove(changeId: ChangeId): void {
    this.present.delete(changeId);
  }
  async has(changeId: ChangeId) {
    return this.present.has(changeId);
  }
}

const gateKey = (c: ChangeId, p: string, i: number) => `${c}|${p}|${i}`;

/** Keeps approvals, escalations and open gates in memory. */
export class FakeGateStatus implements GateStatus, BoundGates {
  /** The open gates, oldest first. */
  readonly open: { changeId: ChangeId; gate: string }[] = [];
  readonly withdrawn: { changeId: ChangeId; gate: string; reason: string }[] = [];
  private readonly approvals = new Set<string>();
  private readonly escalations = new Set<string>();
  approve(changeId: ChangeId, phaseId: string, iteration: number): void {
    this.approvals.add(gateKey(changeId, phaseId, iteration));
  }
  escalate(changeId: ChangeId, phaseId: string, iteration: number): void {
    this.escalations.add(gateKey(changeId, phaseId, iteration));
  }
  /** Opens a gate of the change, named `gate`. */
  request(changeId: ChangeId, gate: string): void {
    this.open.push({ changeId, gate });
  }
  /** Returns a function that undoes the withdrawals made since this call. */
  checkpoint(): () => void {
    const [open, withdrawn] = [[...this.open], [...this.withdrawn]];
    return () => {
      this.open.splice(0, this.open.length, ...open);
      this.withdrawn.splice(0, this.withdrawn.length, ...withdrawn);
    };
  }
  async withdrawOpen(changeId: ChangeId, reason: string) {
    const kept = this.open.filter((g) => g.changeId !== changeId);
    const closing = this.open.filter((g) => g.changeId === changeId);
    this.open.splice(0, this.open.length, ...kept);
    this.withdrawn.push(...closing.map((g) => ({ ...g, reason })));
  }
  async approved(changeId: ChangeId, phaseId: string, iteration: number) {
    return this.approvals.has(gateKey(changeId, phaseId, iteration));
  }
  async escalated(changeId: ChangeId, phaseId: string, iteration: number) {
    return this.escalations.has(gateKey(changeId, phaseId, iteration));
  }
}

/** The revision of each plan; a change has none until its first `revise`. */
export class FakePlanRevisions implements PlanRevisions {
  private readonly revisions = new Map<ChangeId, number>();
  revise(changeId: ChangeId): void {
    this.revisions.set(changeId, (this.revisions.get(changeId) ?? 0) + 1);
  }
  async current(changeId: ChangeId) {
    return this.revisions.get(changeId);
  }
}

export class FakeExitCheck implements PhaseExitCheck {
  private readonly reported = new Map<string, readonly ExitIssue[]>();
  report(changeId: ChangeId, phaseId: string, issues: readonly ExitIssue[]): void {
    this.reported.set(`${changeId}|${phaseId}`, issues);
  }
  async issues(input: { change: { id: ChangeId }; phase: { id: string }; iteration: number }) {
    return this.reported.get(`${input.change.id}|${input.phase.id}`) ?? [];
  }
}

export class FakeStatusSignals implements StatusSignalSource {
  readonly calls: ProjectId[] = [];
  private readonly byProject = new Map<ProjectId, Map<ChangeId, readonly StatusReason[]>>();
  set(projectId: ProjectId, changeId: ChangeId, reasons: readonly StatusReason[]): void {
    const map = this.byProject.get(projectId) ?? new Map<ChangeId, readonly StatusReason[]>();
    map.set(changeId, reasons);
    this.byProject.set(projectId, map);
  }
  async signals(projectId: ProjectId) {
    this.calls.push(projectId);
    return new Map(this.byProject.get(projectId) ?? []);
  }
}

export class FakeMainSessions implements MainSessions {
  readonly opened: { projectId: ProjectId; changeId: ChangeId }[] = [];
  readonly replaced: ChangeId[] = [];
  readonly interrupts: ChangeId[] = [];
  /** The session that was current when its change's sessions were closed. */
  readonly closed: SessionId[] = [];
  private readonly history = new Map<ChangeId, SessionId[]>();
  private readonly ended = new Set<SessionId>();
  private failures = 0;
  private counter = 0;

  /** The next `open`, `replace`, `replaceEnded` or `interrupt` fails with `unavailable`, once. */
  failNext(): void {
    this.failures += 1;
  }
  /** Marks the current session of the change as ended. */
  end(changeId: ChangeId): void {
    const session = this.holderOf(changeId);
    if (session !== undefined) this.ended.add(session);
  }
  /** Every session of the change, oldest first. */
  sessionsOf(changeId: ChangeId): readonly SessionId[] {
    return this.history.get(changeId) ?? [];
  }
  private holderOf(changeId: ChangeId): SessionId | undefined {
    return this.history.get(changeId)?.at(-1);
  }
  private fails(): boolean {
    if (this.failures === 0) return false;
    this.failures -= 1;
    return true;
  }
  private add(changeId: ChangeId): SessionId {
    this.counter += 1;
    const session = idOf("session", `main-session-${this.counter}`);
    this.history.set(changeId, [...this.sessionsOf(changeId), session]);
    return session;
  }
  private unavailable() {
    return err(domainError("unavailable", "session unavailable"));
  }
  async open(req: { projectId: ProjectId; changeId: ChangeId }) {
    if (this.fails()) return this.unavailable();
    const holder = this.holderOf(req.changeId);
    if (holder !== undefined && !this.ended.has(holder)) return ok(holder);
    this.opened.push(req);
    return ok(this.add(req.changeId));
  }
  async current(id: ChangeId) {
    return this.holderOf(id);
  }
  async replace(id: ChangeId) {
    if (this.fails()) return this.unavailable();
    const replaced = this.holderOf(id) !== undefined;
    if (replaced) this.replaced.push(id);
    return ok({ session: this.add(id), replaced });
  }
  async replaceEnded(id: ChangeId) {
    const holder = this.holderOf(id);
    if (holder === undefined || this.ended.has(holder)) return this.replace(id);
    return ok({ session: holder, replaced: false });
  }
  async interrupt(id: ChangeId) {
    if (this.fails()) return this.unavailable();
    this.interrupts.push(id);
    return ok(undefined);
  }
  async close(id: ChangeId) {
    const holder = this.holderOf(id);
    if (holder !== undefined) this.closed.push(holder);
  }
}

export class FakeInputSink implements InputSink {
  readonly inputs: Parameters<InputSink["enqueue"]>[0][] = [];
  private readonly consumed = new Set<string>();
  private failures = 0;

  /** `mains` tells `given` which sessions a change had; without it every stored key is held. */
  constructor(private readonly mains?: Pick<FakeMainSessions, "sessionsOf">) {}

  /** The next `enqueue` is refused with `invalid-input`, once. */
  failNext(): void {
    this.failures += 1;
  }
  /** The session has read every Input it holds now. */
  read(sessionId: SessionId): void {
    for (const i of this.inputs) if (i.sessionId === sessionId) this.consumed.add(i.key);
  }
  async enqueue(req: Parameters<InputSink["enqueue"]>[0]) {
    if (this.failures > 0) {
      this.failures -= 1;
      return err(domainError("invalid-input", "input refused"));
    }
    if (!this.inputs.some((i) => i.key === req.key)) this.inputs.push(req);
    return ok(undefined);
  }
  async given({ changeId, key }: Parameters<InputSink["given"]>[0]) {
    const sessions = this.mains?.sessionsOf(changeId);
    const holding = this.inputs.filter(
      (i) => i.key === key || (sessions ?? []).some((s) => i.key === `${key}:${s}`),
    );
    if (holding.length === 0) return "none";
    const holder = sessions?.at(-1);
    const held = holding.some(
      (i) => holder === undefined || i.sessionId === holder || !this.consumed.has(i.key),
    );
    return held ? "held" : "earlier";
  }
}

export class FakePhaseEntries implements PhaseEntries {
  readonly calls: Parameters<PhaseEntries["render"]>[0][] = [];
  private failures = 0;

  /** The next `render` fails with `unavailable`, once. */
  failNext(): void {
    this.failures += 1;
  }
  async render(req: Parameters<PhaseEntries["render"]>[0]) {
    this.calls.push(req);
    if (this.failures > 0) {
      this.failures -= 1;
      return err(domainError("unavailable", "phase entry unavailable"));
    }
    return ok(`phase:${req.phase.phaseId}:${req.phase.iteration}`);
  }
}

/** Keeps stuck requests in memory. */
export class FakeStuckRequests implements StuckRequests, StuckRaiser {
  readonly raised: { id: RequestId; changeId: ChangeId; iterations: number; reason: string }[] = [];
  private readonly answers = new Map<RequestId, LatestStuck["answer"]>();

  /** Returns a function that drops the requests raised since this call. */
  checkpoint(): () => void {
    const before = [...this.raised];
    return () => void this.raised.splice(0, this.raised.length, ...before);
  }

  private newest(changeId: ChangeId, iterations: number): LatestStuck | undefined {
    const found = this.raised.findLast(
      (r) => r.changeId === changeId && r.iterations === iterations,
    );
    return found && { id: found.id, answer: this.answers.get(found.id) ?? "pending" };
  }
  async raise(req: { changeId: ChangeId; iterations: number; reason: string }) {
    const newest = this.newest(req.changeId, req.iterations);
    if (newest !== undefined && newest.answer !== "not-allowing") {
      return { id: newest.id, was: "stored" as const };
    }
    const id = idOf("request", `stuck-${this.raised.length + 1}`);
    this.raised.push({ id, ...req });
    return { id, was: newest === undefined ? ("first" as const) : ("again" as const) };
  }
  /** `not-allowing` stands for `stop` and for a withdrawn request. */
  setAnswer(id: RequestId, answer: LatestStuck["answer"]): void {
    this.answers.set(id, answer);
  }
  async latest(req: { changeId: ChangeId; iterations: number }) {
    return this.newest(req.changeId, req.iterations);
  }
}

export { FakeStuckRequests as InMemoryStuckRequests };

type ClosingCall =
  | ({ kind: "merged" } & Parameters<ChangeClosing["merged"]>[0])
  | ({ kind: "abandoned" | "returned" } & Parameters<ChangeClosing["abandoned"]>[0]);

/** Records its calls, refused ones included; accepts everything until told otherwise. */
export class FakeChangeClosing implements ChangeClosing {
  readonly calls: ClosingCall[] = [];
  private issues: readonly ExitIssue[] = [];
  private answer: "done" | "merge-in-progress" = "done";

  /** Every later `merged` answers `issues`. */
  refuseMerge(issues: readonly ExitIssue[]): void {
    this.issues = issues;
  }
  /** Every later `abandoned` and `returned` gives `answer`. */
  setAnswer(answer: "done" | "merge-in-progress"): void {
    this.answer = answer;
  }
  /** Returns a function that drops the calls recorded since this call. */
  checkpoint(): () => void {
    const before = [...this.calls];
    return () => void this.calls.splice(0, this.calls.length, ...before);
  }
  async merged(req: Parameters<ChangeClosing["merged"]>[0]) {
    this.calls.push({ kind: "merged", ...req });
    return this.issues;
  }
  async abandoned(req: Parameters<ChangeClosing["abandoned"]>[0]) {
    this.calls.push({ kind: "abandoned", ...req });
    return this.answer;
  }
  async returned(req: Parameters<ChangeClosing["returned"]>[0]) {
    this.calls.push({ kind: "returned", ...req });
    return this.answer;
  }
}

/** A real transaction; a rollback also restores the fakes that write. */
export class FakeChangeUnits implements ChangeUnits {
  constructor(
    private readonly db: Kysely<OutboxTables & ChangesTables>,
    private readonly clock: Clock,
    private readonly bound: Readonly<{
      stuck: FakeStuckRequests;
      closing?: FakeChangeClosing;
      gates: BoundGates & Partial<Pick<FakeGateStatus, "checkpoint">>;
      deltas: BoundPorts["deltas"];
      plans?: PlanRevisions;
    }>,
  ) {}

  async transact<T>(work: (unit: ChangeUnit, bound: BoundPorts) => Promise<T>) {
    const { stuck, gates, deltas } = this.bound;
    const { closing = new FakeChangeClosing(), plans = new FakePlanRevisions() } = this.bound;
    const restores = [stuck.checkpoint(), closing.checkpoint(), gates.checkpoint?.()];
    try {
      return await transact(this.db, this.clock, (uow: ChangeUnit) =>
        work(uow, { stuck, closing, gates, deltas, plans }),
      );
    } catch (error) {
      for (const restore of restores) restore?.();
      throw error;
    }
  }
}

export class FakeIncomingFindings implements IncomingFindings {
  private readonly byChange = new Map<ChangeId, readonly IncomingFinding[]>();
  readonly handedOver: ChangeId[] = [];

  set(changeId: ChangeId, findings: readonly IncomingFinding[]): void {
    this.byChange.set(changeId, findings);
  }
  async of(changeId: ChangeId) {
    return this.byChange.get(changeId) ?? [];
  }
  async handOver(changeId: ChangeId) {
    this.handedOver.push(changeId);
  }
}
