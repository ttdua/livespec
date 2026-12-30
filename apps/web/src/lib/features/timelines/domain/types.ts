import type { Change, TimelineStep } from "@livespec/changes";
import type { ChangeId, Effort, SessionId, SessionRole, UnitStatus } from "@livespec/contracts";
import type { DeltaOp, DocItem } from "@livespec/durable-docs";
import type { Attempt } from "@livespec/fix-loop";
import type { Input, InputClass, InputState } from "@livespec/inputs";
import type { RequestRow } from "@livespec/requests";
import type { RoundView } from "@livespec/reviews";
import type { ActivityKind, DiffLine, PoolSessionState, ToolSummary } from "@livespec/session-pool";
import type { FindingStatus, ShapingDetail, ShapingStep } from "@livespec/shapings";
import type { UnitsView } from "@livespec/units";
import type { DialogRef } from "#lib/features/dialogs/domain.ts";

export type TimelineRef = Readonly<{ kind: "change" | "shaping"; id: string }>;

export type RowActor = "you" | "agent" | "livespec";

export type UnitStep = Readonly<{
  key: string;
  name: "implement" | "retry" | "fix" | "review" | "re-review";
  persona?: string;
  /** `stopped`: a start whose finish can no longer come. */
  outcome: "running" | "green" | "red" | "clean" | "findings" | "cancelled" | "stopped";
  at: string;
  sessionId?: string;
  /** The step's detail no longer changes. */
  final: boolean;
}>;

export type UnitLine = Readonly<{
  unitId: string;
  name: string;
  /** The unit's present status: on the current phase row only, but `dropped` on every row. */
  status?: UnitStatus | "dropped";
  /** Names of the units a blocked unit waits for; empty on an earlier phase row. */
  waitsFor: readonly string[];
  /** The steps of one phase iteration, oldest first. */
  steps: readonly UnitStep[];
}>;

export type TimelineRow = Readonly<{
  key: string;
  kind: "phase" | "event" | "request" | "review" | "shaping";
  title: string;
  iteration?: number;
  outcome?: "current" | "done" | "returned" | "stopped";
  note?: string;
  actor: RowActor;
  /** ISO time. */
  at: string;
  /** The row, or a request nested under it, waits for the user. */
  waiting: boolean;
  sessionId?: string;
  /** `ref:` text of the item the row is about. */
  reference?: string;
  /** The row's detail no longer changes. */
  final: boolean;
  children: readonly TimelineRow[];
  units: readonly UnitLine[];
}>;

export type ExpectedPhase = Readonly<{ phaseId: string; label: string }>;

export type TimelineView = Readonly<{
  version: string;
  rows: readonly TimelineRow[];
  expected: readonly ExpectedPhase[];
}>;

/**
 * `ref` is absent for an item that does not exist yet, such as one a spec delta adds. `itemKind`
 * is the kind in words, given for an item whose kind the label and `ref` do not tell.
 */
export type LabelledReference = Readonly<{ label: string; ref?: string; itemKind?: string }>;

export type DetailBlock = Readonly<
  | { kind: "text"; text: string }
  | { kind: "output"; text: string; cut: boolean }
  | { kind: "list"; items: readonly string[] }
  | { kind: "references"; items: readonly LabelledReference[] }
  | { kind: "replaced" }
>;

/** An empty part has no recorded data. */
export type RowDetail = Readonly<{
  brief: readonly DetailBlock[];
  report: readonly DetailBlock[];
  documents: readonly DetailBlock[];
}>;

export type RelatedItem = Readonly<
  | { kind: "dialog"; ref: DialogRef; title: string; state: string; note?: string }
  | ({ kind: "reference"; note?: string } & LabelledReference)
>;

export type RelatedGroup = Readonly<{
  id: string;
  label: string;
  items: readonly RelatedItem[];
}>;

export type ActionId = "pause" | "resume" | "interrupt" | "new-session";

export type ChangeBody = Readonly<{
  projectId: string;
  status: string;
  /** One line per status reason. */
  reasons: readonly string[];
  actions: readonly ActionId[];
  groups: readonly RelatedGroup[];
}>;

export type ShapingFindingView = Readonly<{
  /** Unique within the Shaping. */
  seq: number;
  claim: string;
  status: FindingStatus;
  evidence: readonly string[];
}>;

export type ShapingOutcomeView = Readonly<
  | { kind: "approved"; changes: readonly LabelledReference[]; noChangeReason?: string }
  | { kind: "declined"; reason: string }
>;

export type ShapingBody = ChangeBody &
  Readonly<{
    findings: readonly ShapingFindingView[];
    /** Set once the Shaping is closed. */
    outcome?: ShapingOutcomeView;
  }>;

export type SessionBody = Readonly<{
  projectId: string;
  label: string;
  role: SessionRole;
  state: PoolSessionState;
  agent?: string;
  model?: string;
  effort?: Effort;
  /** ISO time. */
  startedAt: string;
  endedAt?: string;
  /** The session waits for the user's message after an interrupt. */
  held: boolean;
  canStop: boolean;
  groups: readonly RelatedGroup[];
}>;

export type ActivityPage = Readonly<{
  version: number;
  /** Ascending by `seq`. */
  rows: readonly Readonly<{
    seq: number;
    kind: ActivityKind;
    text: string;
    at: string;
    summary?: ToolSummary;
  }>[];
  hasOlder: boolean;
}>;

export type ActivityDetailView = Readonly<{
  files: readonly Readonly<{ path: string; cut: boolean; lines: readonly DiffLine[] }>[];
  omittedDiffs: number;
  output?: Readonly<{ text: string; cut: boolean }>;
}>;

export type InputView = Readonly<{
  id: string;
  class: InputClass;
  firstLine: string;
  text: string;
  state: InputState;
  ackLine?: string;
  at: string;
}>;

export type ThreadPage = Readonly<{
  /** Oldest first. */
  messages: readonly Readonly<{
    id: string;
    author: "you" | "orchestrator";
    text: string;
    at: string;
  }>[];
  next?: string;
}>;

/** What the timeline of a change is built from. */
export type ChangeFacts = Readonly<{
  change: Change;
  steps: readonly TimelineStep[];
  units: UnitsView;
  rounds: readonly RoundView[];
  requests: readonly RequestRow[];
  /** The sessions the fix loop used for the units, in order. */
  attempts: readonly Pick<Attempt, "unitId" | "sessionId" | "taskId" | "openedAt">[];
  /** Every session of the change, oldest first. */
  sessions: readonly SessionFacts[];
}>;

/** What the details of a Shaping's rows are built from. */
export type ShapingFacts = Readonly<{
  detail: ShapingDetail;
  steps: readonly ShapingStep[];
  requests: readonly RequestRow[];
}>;

/** What the details of a change's rows need beyond its timeline. */
export type RowExtras = Readonly<{
  /** Idempotency key of the row's phase entry; absent for a row without a phase. */
  entryKey?: string;
  /** Inputs of every main session the change had. */
  inputs: readonly Input[];
  delta: readonly DeltaOp[];
  living: readonly DocItem[];
  /** Names of the project's changes. */
  names: ReadonlyMap<ChangeId, string>;
}>;

/** The part of the pool's `SessionView` the timelines read. */
export type SessionFacts = Readonly<{
  id: SessionId;
  role: SessionRole;
  state: PoolSessionState;
  held: boolean;
  /** Whether the session holds its role now. */
  current: boolean;
  /** Kept by the session that replaces this one after a restart. Internal: never shown. */
  taskId: string;
  createdAt: Date;
}>;
