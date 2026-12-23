import type { SessionId, UnitId } from "@livespec/contracts";

/** The task of one round of one dispatch. */
export type RoundTask = {
  readonly taskId: string;
  readonly run: number;
  readonly round: number;
};

const ofRound = (kind: string, t: RoundTask): string =>
  `fix-loop:${kind}:${t.taskId}:${t.run}:${t.round}`;

/** Idempotency keys of the Inputs the loop enqueues. */
export const inputKeys = {
  unitTask: (t: RoundTask): string => ofRound("task", t),
  /** `earlier` counts the round's reminders before this one. */
  unitReminder: (t: RoundTask, earlier: number): string =>
    earlier === 0 ? ofRound("remind", t) : `${ofRound("remind", t)}:${earlier}`,
  sentBack: (t: RoundTask, sentBack: number): string => `${ofRound("sent-back", t)}:${sentBack}`,
  reviewTask: (taskId: string): string => `fix-loop:task:${taskId}`,
  reviewReminder: (taskId: string): string => `fix-loop:remind:${taskId}`,
  end: (b: { readonly unitId: UnitId; readonly run: number }): string =>
    `fix-loop:end:${b.unitId}:${b.run}`,
  reviewEnd: (sessionId: SessionId): string => `fix-loop:review:${sessionId}`,
  /** `id` is new per call. */
  question: (id: string): string => `fix-loop:question:${id}`,
  /** `id` is new per call. */
  note: (id: string): string => `fix-loop:note:${id}`,
} as const;
