import type { ProjectId, SessionId } from "@livespec/contracts";
import type { ScoutFinding, Survey, SurveySubject } from "../domain/survey.ts";

export type PoolSessionStateName =
  "pending" | "starting" | "idle" | "running" | "resting" | "closed" | "failed" | "exited";

/** The pool sessions of a scout task, and closing them. */
export interface ScoutTaskSessions {
  ofTask(q: {
    taskId: string;
    subject: SurveySubject;
  }): Promise<readonly { id: SessionId; state: PoolSessionStateName }[]>;
  close(id: SessionId): Promise<void>;
}

/** The dispatching session's role on a subject. */
export interface ParentSessions {
  /**
   * The session that holds the role of `dispatcher` now, in whatever state it is; `undefined` for
   * a closed subject or an unknown dispatcher.
   */
  holderOf(dispatcher: SessionId, subject: SurveySubject): Promise<SessionId | undefined>;
}

/** The Input queue; throws on failure so the outbox retries. Class `signal`. */
export interface ResultInputs {
  enqueue(i: {
    projectId: ProjectId;
    sessionId: SessionId;
    text: string;
    idempotencyKey: string;
  }): Promise<void>;
}

/** Survey storage over the outer store or a unit's transaction. */
export interface SurveyRepository {
  /** Stores a new survey; `false` when its task id is already stored. */
  insertIfAbsent(survey: Survey): Promise<boolean>;
  byTask(taskId: string): Promise<Survey | undefined>;
  byId(id: SessionId): Promise<Survey | undefined>;
  /** Opening order. */
  listBySubject(subject: SurveySubject): Promise<readonly Survey[]>;
  listOpen(): Promise<readonly Survey[]>;
  appendFindings(surveyId: SessionId, findings: readonly ScoutFinding[]): Promise<void>;
  /** Writes state, result, close time and version of the survey. */
  saveState(survey: Survey): Promise<void>;
}
