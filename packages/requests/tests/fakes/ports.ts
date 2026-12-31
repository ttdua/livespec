import {
  err,
  domainError,
  idOf,
  ok,
  type ChangeId,
  type Clock,
  type DomainError,
  type DomainEvent,
  type ProjectId,
  type RequestId,
  type SessionId,
  type ShapingId,
} from "@livespec/contracts";
import { formatReference, type Reference } from "@livespec/references";
import { transact, type OutboxTables, type TransactResult } from "@livespec/store";
import type { Kysely } from "kysely";
import type {
  EvidenceResolution,
  FindingsReport,
  ReviewFinding,
} from "../../src/domain/request.ts";
import type {
  AnswerChecks,
  AnswerDrafts,
  AnswerUnits,
  AskerSessions,
  DefineGateConditions,
  EvidenceResolver,
  MainSessionOf,
  RequestInputs,
  RequestUnit,
  ReviewApproval,
  ReviewedShaping,
  ReviewedShapings,
  ReviewFindings,
} from "../../src/server/ports.ts";
import type { InlineComment } from "../../src/domain/request.ts";
import type { RequestsTables } from "../../src/store/schema.ts";

/** Unknown references resolve `current` at their own version unless set otherwise. */
export class FakeEvidenceResolver implements EvidenceResolver {
  readonly calls: { projectId: ProjectId; refs: readonly Reference[] }[] = [];
  private readonly known = new Map<string, EvidenceResolution["status"]>();
  private readonly versions = new Map<string, number>();
  readonly loads: { projectId: ProjectId; refs: readonly Reference[] }[] = [];
  private readonly unavailable = new Set<string>();

  /** `load` returns `ref` as not checked, and it resolves `missing` unless `set` afterwards. */
  setUnavailable(ref: Reference): void {
    this.unavailable.add(formatReference(ref));
    this.set(ref, "missing");
  }
  async load(projectId: ProjectId, refs: readonly Reference[]) {
    this.loads.push({ projectId, refs });
    return refs.filter((ref) => this.unavailable.has(formatReference(ref)));
  }
  set(ref: Reference, status: EvidenceResolution["status"], version?: number): void {
    const key = formatReference(ref);
    this.known.set(key, status);
    if (version === undefined) this.versions.delete(key);
    else this.versions.set(key, version);
  }
  async resolveMany(projectId: ProjectId, refs: readonly Reference[]) {
    this.calls.push({ projectId, refs });
    return refs.map((reference): EvidenceResolution => {
      const key = formatReference(reference);
      const status = this.known.get(key) ?? "current";
      const currentVersion = this.versions.get(key);
      return {
        reference,
        status,
        ...(status === "missing" ? {} : { currentVersion: currentVersion ?? reference.version }),
      };
    });
  }
}

const findingsKey = (c: ChangeId, p: string, i: number, review: string) =>
  `${c}|${p}|${i}|${review}`;

/** Refuses nothing unless a refusal is set for the change. */
export class FakeDefineGateConditions implements DefineGateConditions {
  readonly calls: Parameters<DefineGateConditions["refusal"]>[0][] = [];
  private readonly refusals = new Map<ChangeId, DomainError<string>>();

  refuse(changeId: ChangeId, refusal: DomainError<string>): void {
    this.refusals.set(changeId, refusal);
  }
  async refusal(q: Parameters<DefineGateConditions["refusal"]>[0]) {
    this.calls.push(q);
    return this.refusals.get(q.changeId);
  }
}

/** Reports `{ ran: false, findings: [] }` unless set. */
export class FakeReviewFindings implements ReviewFindings {
  readonly calls: Parameters<ReviewFindings["ofPhase"]>[0][] = [];
  private readonly reports = new Map<string, FindingsReport>();

  set(
    q: Parameters<ReviewFindings["ofPhase"]>[0],
    findings: readonly ReviewFinding[],
    ran = true,
  ): void {
    this.reports.set(findingsKey(q.changeId, q.phaseId, q.iteration, q.review), { ran, findings });
  }
  async ofPhase(q: Parameters<ReviewFindings["ofPhase"]>[0]) {
    this.calls.push(q);
    return (
      this.reports.get(findingsKey(q.changeId, q.phaseId, q.iteration, q.review)) ?? {
        ran: false,
        findings: [],
      }
    );
  }
}

export class RecordingRequestInputs implements RequestInputs {
  readonly inputs: Parameters<RequestInputs["enqueue"]>[0][] = [];
  private rejections: ("invalid-input" | "session-not-found")[] = [];
  /** The next `enqueue` fails with `code`, once. */
  failNext(code: "invalid-input" | "session-not-found" = "invalid-input"): void {
    this.rejections.push(code);
  }
  async enqueue(req: Parameters<RequestInputs["enqueue"]>[0]) {
    const rejection = this.rejections.shift();
    if (rejection !== undefined) return err(domainError(rejection, "input rejected"));
    if (!this.inputs.some((i) => i.sessionId === req.sessionId && i.key === req.key)) {
      this.inputs.push(req);
    }
    return ok(undefined);
  }
}

/** Every session holds its own role unless `replace` gave it to another one. */
export class FakeAskerSessions implements AskerSessions {
  readonly calls: SessionId[] = [];
  private readonly holders = new Map<SessionId, SessionId>();
  replace(asker: SessionId, holder: SessionId): void {
    this.holders.set(asker, holder);
  }
  async holderOf(asker: SessionId) {
    this.calls.push(asker);
    return this.holders.get(asker) ?? asker;
  }
}

export class FakeMainSessionOf implements MainSessionOf {
  private readonly sessions = new Map<ChangeId, SessionId>();
  private readonly shapingSessions = new Map<ShapingId, SessionId>();
  set(changeId: ChangeId, sessionId: SessionId | undefined): void {
    if (sessionId === undefined) this.sessions.delete(changeId);
    else this.sessions.set(changeId, sessionId);
  }
  async of(changeId: ChangeId) {
    return this.sessions.get(changeId);
  }
  setShaping(shapingId: ShapingId, sessionId: SessionId | undefined): void {
    if (sessionId === undefined) this.shapingSessions.delete(shapingId);
    else this.shapingSessions.set(shapingId, sessionId);
  }
  async ofShaping(shapingId: ShapingId) {
    return this.shapingSessions.get(shapingId);
  }
}

export type FakeReviewDecision = {
  kind: "approve" | "request-changes";
  shapingId: ShapingId;
  requestId: RequestId;
  note?: string;
  notes?: string;
  comments?: readonly InlineComment[];
  proposal?: unknown;
};

type Refusal = { code: string; message: string; details?: Record<string, unknown> };

/**
 * Runs a real transaction on `db`. A Shaping not set has version 1. Each decision is recorded in
 * `decisions` and as one event on the unit; `decisions` is restored when the work throws.
 */
export class FakeReviewedShapings implements ReviewedShapings {
  readonly versions = new Map<ShapingId, number>();
  readonly decisions: FakeReviewDecision[] = [];
  private refusal: Refusal | undefined;
  private events = 0;
  private nameTaken = false;

  constructor(
    private readonly db: Kysely<OutboxTables & RequestsTables>,
    private readonly clock: Clock,
  ) {}

  /** The next approval answers that a shown name is taken, after it was recorded. */
  takeName(): void {
    this.nameTaken = true;
  }

  /** The next decision is refused after it was recorded, once. */
  refuse(code: string, message: string, details?: Record<string, unknown>): void {
    this.refusal = { code, message, ...(details === undefined ? {} : { details }) };
  }

  transact<T>(
    work: (unit: RequestUnit, shaping: ReviewedShaping) => Promise<T>,
  ): Promise<TransactResult<T, DomainEvent>> {
    return transact(this.db, this.clock, async (unit: RequestUnit) => {
      const before = this.decisions.length;
      try {
        return await work(unit, this.boundTo(unit));
      } catch (error) {
        this.decisions.length = before;
        throw error;
      }
    });
  }

  private boundTo(unit: RequestUnit): ReviewedShaping {
    return {
      version: async (id) => this.versions.get(id) ?? 1,
      approve: async (req) => this.approve(unit, { kind: "approve", ...req }),
      requestChanges: async (req) => this.decide(unit, { kind: "request-changes", ...req }),
    };
  }

  private approve(unit: RequestUnit, decision: FakeReviewDecision): ReviewApproval {
    const decided = this.decide(unit, decision);
    const taken = this.nameTaken;
    this.nameTaken = false;
    if (taken) return { kind: "names-changed" };
    return decided.ok ? { kind: "approved" } : { kind: "refused", error: decided.error };
  }

  private decide(unit: RequestUnit, decision: FakeReviewDecision) {
    const { kind, shapingId } = decision;
    this.decisions.push(decision);
    this.events += 1;
    const event = {
      id: idOf("event", `shaping-event-${this.events}`),
      occurredAt: this.clock.now(),
      projectId: idOf("project", "p1"),
    };
    unit.recordEvent(
      kind === "approve"
        ? { ...event, type: "shaping.approved", payload: { shapingId, changeIds: [] } }
        : {
            ...event,
            type: "shaping.step-recorded",
            payload: { shapingId, step: "changes-requested" },
          },
    );
    const refusal = this.refusal;
    this.refusal = undefined;
    return refusal === undefined
      ? ok(undefined)
      : err(domainError(refusal.code, refusal.message, refusal.details));
  }
}

/**
 * Runs a real transaction on `db` with checks over the given fakes. `reads` lists the checks read
 * through a unit.
 */
export class FakeAnswerUnits implements AnswerUnits {
  readonly reads: ("evidence" | "findings" | "conditions")[] = [];
  private hook: (() => Promise<void> | void) | undefined;

  constructor(
    private readonly db: Kysely<OutboxTables & RequestsTables>,
    private readonly clock: Clock,
    private readonly fakes: {
      evidence: FakeEvidenceResolver;
      findings: FakeReviewFindings;
      conditions: FakeDefineGateConditions;
    },
  ) {}

  /** Runs `hook` once, before the next transaction opens. */
  beforeStore(hook: () => Promise<void> | void): void {
    this.hook = hook;
  }

  /** The reads of the fakes that did not go through a unit. */
  readsOutside(): number {
    const { evidence, findings, conditions } = this.fakes;
    return (
      evidence.calls.length + findings.calls.length + conditions.calls.length - this.reads.length
    );
  }

  async transact<T>(
    work: (unit: RequestUnit, checks: AnswerChecks) => Promise<T>,
  ): Promise<TransactResult<T, DomainEvent>> {
    const hook = this.hook;
    this.hook = undefined;
    await hook?.();
    return transact(this.db, this.clock, (unit: RequestUnit) => work(unit, this.checks()));
  }

  private checks(): AnswerChecks {
    const { evidence, findings, conditions } = this.fakes;
    return {
      evidence: {
        resolveMany: (projectId, refs) => {
          this.reads.push("evidence");
          return evidence.resolveMany(projectId, refs);
        },
      },
      findings: {
        ofPhase: (query) => {
          this.reads.push("findings");
          return findings.ofPhase(query);
        },
      },
      conditions: {
        refusal: (query) => {
          this.reads.push("conditions");
          return conditions.refusal(query);
        },
      },
    };
  }
}

export class RecordingAnswerDrafts implements AnswerDrafts {
  readonly cleared: string[] = [];
  async clear(key: string) {
    this.cleared.push(key);
  }
}
