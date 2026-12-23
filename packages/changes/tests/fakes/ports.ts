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
import type { ChangesTables } from "../../src/store/schema.ts";
import type {
  ChangeUnit,
  GateStatus,
  IncomingFinding,
  IncomingFindings,
  InputSink,
  MainSessions,
  PackFlows,
  PhaseEntries,
  PhaseExitCheck,
  PhaseTrigger,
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
  async has(changeId: ChangeId) {
    return this.present.has(changeId);
  }
}

const gateKey = (c: ChangeId, p: string, i: number) => `${c}|${p}|${i}`;

export class FakeGateStatus implements GateStatus {
  private readonly approvals = new Set<string>();
  private readonly escalations = new Set<string>();
  approve(changeId: ChangeId, phaseId: string, iteration: number): void {
    this.approvals.add(gateKey(changeId, phaseId, iteration));
  }
  escalate(changeId: ChangeId, phaseId: string, iteration: number): void {
    this.escalations.add(gateKey(changeId, phaseId, iteration));
  }
  async approved(changeId: ChangeId, phaseId: string, iteration: number) {
    return this.approvals.has(gateKey(changeId, phaseId, iteration));
  }
  async escalated(changeId: ChangeId, phaseId: string, iteration: number) {
    return this.escalations.has(gateKey(changeId, phaseId, iteration));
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
  readonly opened: { projectId: ProjectId; changeId: ChangeId; generation: number }[] = [];
  readonly replaced: { changeId: ChangeId; from: SessionId; generation: number }[] = [];
  readonly interrupts: SessionId[] = [];
  readonly closed: SessionId[] = [];
  private readonly bySlot = new Map<string, SessionId>();
  private failures = 0;
  private counter = 0;

  /** The next `open` or `replace` fails with `unavailable`, once. */
  failNext(): void {
    this.failures += 1;
  }
  private fails(): boolean {
    if (this.failures === 0) return false;
    this.failures -= 1;
    return true;
  }
  private fresh(): SessionId {
    this.counter += 1;
    return idOf("session", `main-session-${this.counter}`);
  }
  async open(req: { projectId: ProjectId; changeId: ChangeId; generation: number }) {
    if (this.fails()) return err(domainError("unavailable", "session unavailable"));
    const slot = `${req.changeId}|${req.generation}`;
    let session = this.bySlot.get(slot);
    if (session === undefined) {
      session = this.fresh();
      this.bySlot.set(slot, session);
      this.opened.push(req);
    }
    return ok(session);
  }
  async replace(req: { changeId: ChangeId; from: SessionId; generation: number }) {
    if (this.fails()) return err(domainError("unavailable", "session unavailable"));
    const slot = `${req.changeId}|${req.generation}`;
    let session = this.bySlot.get(slot);
    if (session === undefined) {
      session = this.fresh();
      this.bySlot.set(slot, session);
      this.replaced.push(req);
    }
    return ok(session);
  }
  async interrupt(session: SessionId) {
    if (this.fails()) return err(domainError("unavailable", "session unavailable"));
    this.interrupts.push(session);
    return ok(undefined);
  }
  async close(session: SessionId) {
    this.closed.push(session);
  }
}

export class FakeInputSink implements InputSink {
  readonly inputs: {
    projectId: ProjectId;
    sessionId: SessionId;
    key: string;
    text: string;
    trigger?: PhaseTrigger;
  }[] = [];
  private failures = 0;

  /** The next `enqueue` is refused with `invalid-input`, once. */
  failNext(): void {
    this.failures += 1;
  }
  async enqueue(req: Parameters<InputSink["enqueue"]>[0]) {
    if (this.failures > 0) {
      this.failures -= 1;
      return err(domainError("invalid-input", "input refused"));
    }
    if (!this.inputs.some((i) => i.sessionId === req.sessionId && i.key === req.key)) {
      this.inputs.push(req);
    }
    return ok(undefined);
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
export class FakeStuckRequests implements StuckRequests {
  readonly raised: { id: RequestId; changeId: ChangeId; iterations: number; reason: string }[] = [];
  private readonly answers = new Map<RequestId, "allowing" | "not-allowing" | "pending">();

  constructor(
    private readonly db: Kysely<OutboxTables & ChangesTables>,
    private readonly clock: Clock,
  ) {}

  /** A real transaction; a rollback also drops the requests raised inside it. */
  async transact<T>(work: (unit: ChangeUnit, stuck: StuckRaiser) => Promise<T>) {
    const before = [...this.raised];
    try {
      return await transact(this.db, this.clock, (uow: ChangeUnit) =>
        work(uow, { raise: (req) => this.raise(req) }),
      );
    } catch (error) {
      this.raised.splice(0, this.raised.length, ...before);
      throw error;
    }
  }

  async raise(req: { changeId: ChangeId; iterations: number; reason: string }) {
    const known = this.raised.find(
      (r) => r.changeId === req.changeId && r.iterations === req.iterations,
    );
    if (known !== undefined) return known.id;
    const id = idOf("request", `stuck-${this.raised.length + 1}`);
    this.raised.push({ id, ...req });
    return id;
  }
  setAnswer(id: RequestId, answer: "allowing" | "not-allowing" | "pending"): void {
    this.answers.set(id, answer);
  }
  async answer(req: { changeId: ChangeId; id: RequestId }) {
    const owner = this.raised.find((r) => r.id === req.id);
    if (owner === undefined || owner.changeId !== req.changeId) return "not-allowing";
    return this.answers.get(req.id) ?? "pending";
  }
}

export { FakeStuckRequests as InMemoryStuckRequests };

export class FakeIncomingFindings implements IncomingFindings {
  private readonly byChange = new Map<ChangeId, readonly IncomingFinding[]>();

  set(changeId: ChangeId, findings: readonly IncomingFinding[]): void {
    this.byChange.set(changeId, findings);
  }
  async of(changeId: ChangeId) {
    return this.byChange.get(changeId) ?? [];
  }
}
