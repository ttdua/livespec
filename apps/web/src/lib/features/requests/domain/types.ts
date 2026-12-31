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

/** A comment on an item of a request; `target` names the item and `label` is what a person reads. */
export type CommentView = Readonly<{ target: string; label?: string; text: string }>;

type Comments = readonly CommentView[];

export type RequestOutcome =
  | Readonly<{ kind: "answered"; text: string; notes: string; comments: Comments; at: string }>
  | Readonly<{ kind: "withdrawn"; reason: string; at: string }>
  | Readonly<{ kind: "changes-requested"; notes: string; comments: Comments; at: string }>;

export type AnswerMode =
  | Readonly<{
      kind: "form";
      options: readonly OptionView[];
      ownAnswer: boolean;
      requestChanges: boolean;
      later: boolean;
    }>
  | Readonly<{ kind: "awaiting"; notes: string; comments: Comments }>
  | Readonly<{ kind: "closed"; outcome: RequestOutcome }>;

export type RoundOutcome = Readonly<{
  kind: "answered" | "changes-requested" | "withdrawn";
  notes: string;
  comments: Comments;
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
  comments: Comments;
  /** What a main view lets the user change, in its own shape. */
  edits?: unknown;
}>;
