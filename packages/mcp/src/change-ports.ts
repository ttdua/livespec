import type { Async, ChangeId, ProjectId, SessionId } from "@livespec/contracts";
import type { writtenContentSchemas } from "@livespec/durable-docs/content";
import type { Reference } from "@livespec/references";
import type * as v from "valibot";

import type { ChangeToolState } from "./domain/change-tools.ts";
import type { RequestReplies } from "./ports.ts";
import type { QuestionInput } from "./shaping-ports.ts";

/** The session and change a main agent tool acts for, taken from its binding. */
export type ChangeCaller = { sessionId: SessionId; projectId: ProjectId; changeId: ChangeId };

/** What the state check reads; `undefined` when the change does not exist. */
export type ChangeStates = {
  read(id: ChangeId): Promise<ChangeToolState | undefined>;
};

/** The fields of a change document that one call writes; fields left out keep their text. */
export type ChangeDocumentFields = Partial<
  Record<"problem" | "scope" | "outOfScope" | "design", string>
>;

type DocKind = keyof typeof writtenContentSchemas;

type WrittenDoc = {
  [K in DocKind]: { kind: K; content: v.InferOutput<(typeof writtenContentSchemas)[K]> };
}[DocKind];

/** One operation on the spec delta; `item` is the id as the caller wrote it. */
export type DeltaOperationArg =
  | ({ op: "add" } & WrittenDoc)
  | ({ op: "change"; item: string } & WrittenDoc)
  | { op: "remove"; item: string };

/** Each operation is answered on its own, by its index; `reference` when the delta has one. */
export type DeltaOutcome = {
  applied: { index: number; item: string }[];
  refused: { index: number; code: string; message: string }[];
  reference?: string;
};

/** Writes of the change document and the spec delta, as the calling session. */
export type ChangeDrafts = {
  /** A call with no field, or with a blank one, is refused with `invalid-document`. */
  writeDocument(
    by: ChangeCaller,
    fields: ChangeDocumentFields,
  ): Async<{ reference: string }, string>;
  editDelta(by: ChangeCaller, ops: readonly DeltaOperationArg[]): Async<DeltaOutcome, string>;
};

export type GateArg = {
  ask: string;
  whyNow: string;
  ifLater: string;
  claims: readonly { text: string; evidence: readonly Reference[] }[];
  evidence: readonly Reference[];
};

export type QuestionContent = Omit<QuestionInput, "shapingId" | "projectId" | "asker">;

/** Requests about the change, asked by the calling session. */
export type ChangeRequests = {
  /** Opens the Define gate of the current phase and iteration, or revises the open one. */
  gate(by: ChangeCaller, gate: GateArg): Async<{ requestId: string; round: number }, string>;
  /** Opens a non-blocking `question` about the change. */
  question(by: ChangeCaller, question: QuestionContent): Async<{ requestId: string }, string>;
};

export const PROGRESS_MARKS = ["progress", "ready", "blocked"] as const;

export type ProgressMark = (typeof PROGRESS_MARKS)[number];

export type ChangeMessages = {
  /** Acknowledges the caller's oldest unacknowledged message of the user. */
  acknowledge(
    by: ChangeCaller,
    line: string,
  ): Async<{ inputId: string; messageId?: string }, string>;
  /** Hands a chat message of the change back to the orchestrator. */
  handBack(by: ChangeCaller, message: string, reason: string): Async<void, string>;
  /** Records the text and mark on the change's timeline. */
  progress(by: ChangeCaller, entry: { text: string; mark: ProgressMark }): Async<void, string>;
};

export type MainAgentPorts = {
  states: ChangeStates;
  drafts: ChangeDrafts;
  requests: ChangeRequests;
  messages: ChangeMessages;
  replies: RequestReplies;
};
