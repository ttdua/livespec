import type { RequestKind } from "@livespec/contracts";
import type { Reference } from "@livespec/references";

/** A reference chip to show: its fallback label and whether it may say `changed`. */
export type ShownReference = Readonly<{
  reference: Reference;
  label: string;
  trackVersion: boolean;
}>;

/** A cited item: a chip, or a session, which is not in the reference index. */
export type ShownEvidence = ShownReference | Readonly<{ sessionId: string }>;

export type OptionView = Readonly<{
  id: string;
  label: string;
  consequence: string;
  recommended: boolean;
  requiresNotes: boolean;
}>;

export type RequestOutcome =
  | Readonly<{ kind: "answered"; text: string; notes: string; at: string }>
  | Readonly<{ kind: "withdrawn"; reason: string; at: string }>
  | Readonly<{ kind: "changes-requested"; notes: string; at: string }>;

export type AnswerMode =
  | Readonly<{
      kind: "form";
      options: readonly OptionView[];
      ownAnswer: boolean;
      requestChanges: boolean;
      later: boolean;
    }>
  | Readonly<{ kind: "awaiting"; notes: string }>
  | Readonly<{ kind: "closed"; outcome: RequestOutcome }>;

export type RoundOutcome = Readonly<{
  kind: "answered" | "changes-requested" | "withdrawn";
  notes: string;
}>;

export type EarlierRound = Readonly<{
  round: number;
  ask: string;
  whyNow: string;
  evidence: readonly ShownEvidence[];
  options: readonly OptionView[];
  outcome: RoundOutcome;
}>;

export type RequestGroupItem =
  | (Readonly<{ kind: "reference" }> & ShownReference)
  | Readonly<{ kind: "session"; id: string }>
  | Readonly<{ kind: "round"; round: number; outcome: string }>;

export type RequestGroup = Readonly<{
  id: "spec" | "work" | "code" | "review" | "origin" | "history";
  label: string;
  items: readonly RequestGroupItem[];
}>;

export type RequestHeader = Readonly<{
  subject: ShownReference;
  phase?: string;
  unit?: ShownReference;
  attempt?: number;
  sessionId?: string;
  openedAt: string;
  blocking: boolean;
}>;

/** Everything the request dialog shows but the discussion; a remote payload. */
export type RequestDialogView = Readonly<{
  id: string;
  projectId: string;
  kind: RequestKind;
  /** The live version without its panel part. */
  version: string;
  contentVersion: string;
  header: RequestHeader;
  ask: string;
  whyNow: string;
  evidence: readonly ShownEvidence[];
  claims: readonly Readonly<{
    text: string;
    supported: boolean;
    evidence: readonly ShownEvidence[];
  }>[];
  onLater: string;
  answer: AnswerMode;
  earlier: readonly EarlierRound[];
  groups: readonly RequestGroup[];
}>;

export type DiscussionView = Readonly<{
  /** The message count, the panel part of the live version. */
  version: string;
  messages: readonly Readonly<{
    seq: number;
    author: "you" | "agent";
    text: string;
    at: string;
  }>[];
}>;

export type AnswerDraft = Readonly<{
  /** An encoded `Choice`. */
  choice: string | null;
  ownAnswer: string;
  notes: string;
  comments: readonly Readonly<{ target: string; text: string }>[];
}>;
