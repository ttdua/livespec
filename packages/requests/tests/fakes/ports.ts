import {
  err,
  domainError,
  ok,
  type ChangeId,
  type ProjectId,
  type SessionId,
} from "@livespec/contracts";
import { formatReference, type Reference } from "@livespec/references";
import type {
  EvidenceResolution,
  FindingsReport,
  ReviewFinding,
} from "../../src/domain/request.ts";
import type {
  AnswerDrafts,
  EvidenceResolver,
  MainSessionOf,
  RequestInputs,
  ReviewFindings,
} from "../../src/server/ports.ts";

/** Unknown references resolve `current` at their own version unless set otherwise. */
export class FakeEvidenceResolver implements EvidenceResolver {
  readonly calls: { projectId: ProjectId; refs: readonly Reference[] }[] = [];
  private readonly known = new Map<string, EvidenceResolution["status"]>();
  private readonly versions = new Map<string, number>();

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

export class FakeMainSessionOf implements MainSessionOf {
  private readonly sessions = new Map<ChangeId, SessionId>();
  set(changeId: ChangeId, sessionId: SessionId | undefined): void {
    if (sessionId === undefined) this.sessions.delete(changeId);
    else this.sessions.set(changeId, sessionId);
  }
  async of(changeId: ChangeId) {
    return this.sessions.get(changeId);
  }
}

export class RecordingAnswerDrafts implements AnswerDrafts {
  readonly cleared: string[] = [];
  async clear(key: string) {
    this.cleared.push(key);
  }
}
