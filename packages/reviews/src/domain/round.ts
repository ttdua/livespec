import type {
  ChangeId,
  PhaseKind,
  RequestId,
  ProjectId,
  ReviewId,
  SessionId,
  UnitId,
} from "@livespec/contracts";

export type ReviewSubject = { kind: "change" } | { kind: "unit"; unitId: UnitId };

export type Round = {
  id: ReviewId;
  projectId: ProjectId;
  changeId: ChangeId;
  phaseId: string;
  phaseKind: PhaseKind;
  iteration: number;
  subject: ReviewSubject;
  persona?: string;
  number: number;
  reviewerSession: SessionId;
  advisory: boolean;
  headSha: string;
  state: "open" | "completed" | "cancelled";
  /** The reviewer's summary of a completed round, or the reason of a cancelled one. */
  summary?: string;
  openedAt: Date;
  /** When the round left `open`, completed or cancelled. */
  completedAt?: Date;
};

export type SubjectKey = {
  changeId: ChangeId;
  phaseId: string;
  unitId?: UnitId;
  persona?: string;
};

/** `<changeId>/<phaseId>/<unitId|->/<persona|->`. */
export function serializeSubjectKey(key: SubjectKey): string {
  return `${key.changeId}/${key.phaseId}/${key.unitId ?? "-"}/${key.persona ?? "-"}`;
}

export function subjectKeyOf(round: Round): SubjectKey {
  return {
    changeId: round.changeId,
    phaseId: round.phaseId,
    ...(round.subject.kind === "unit" ? { unitId: round.subject.unitId } : {}),
    ...(round.persona === undefined ? {} : { persona: round.persona }),
  };
}

export type RoundBudget = { budgetFrom: number; attempt: number; stuckRequestId?: RequestId };
