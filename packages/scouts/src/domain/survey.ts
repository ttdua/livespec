import type { ChangeId, ProjectId, SessionId, ShapingId } from "@livespec/contracts";

export type SurveySubject =
  | { readonly kind: "shaping"; readonly shapingId: ShapingId }
  | { readonly kind: "change"; readonly changeId: ChangeId };

export type FindingFile = { readonly path: string; readonly line?: number };

export type FindingEvidence =
  | { readonly kind: "file"; readonly path: string; readonly line: number }
  | { readonly kind: "command"; readonly command: string; readonly output: string }
  | { readonly kind: "link"; readonly url: string };

export type ScoutFindingInput = {
  readonly text: string;
  readonly files: readonly FindingFile[];
  readonly evidence: readonly FindingEvidence[];
};

export type ScoutFinding = ScoutFindingInput & { readonly seq: number; readonly recordedAt: Date };

export type ScoutResult = { readonly summary: string; readonly openPoints: readonly string[] };

export type SurveyState =
  | { readonly kind: "open" }
  | { readonly kind: "submitted"; readonly result: ScoutResult; readonly closedAt: Date }
  | { readonly kind: "abandoned"; readonly closedAt: Date };

export type Survey = {
  readonly id: SessionId;
  readonly taskId: string;
  readonly projectId: ProjectId;
  readonly subject: SurveySubject;
  readonly dispatcher: SessionId;
  readonly task: string;
  readonly findings: readonly ScoutFinding[];
  readonly state: SurveyState;
  readonly version: number;
  readonly openedAt: Date;
};

export type OpenSurvey = {
  readonly id: SessionId;
  readonly taskId: string;
  readonly projectId: ProjectId;
  readonly subject: SurveySubject;
  readonly dispatcher: SessionId;
  readonly task: string;
};

export type FindingIssue = { readonly path: string; readonly message: string };

export type RecordOutcome = {
  readonly recorded: readonly number[];
  readonly rejected: readonly {
    readonly index: number;
    readonly issues: readonly FindingIssue[];
  }[];
};

/** A survey that has just been opened: no findings, version 1. */
export const newSurvey = (r: OpenSurvey, at: Date): Survey => ({
  ...r,
  findings: [],
  state: { kind: "open" },
  version: 1,
  openedAt: at,
});
