import type { ProjectId, SessionId } from "@livespec/contracts";
import type { SurveySubject } from "../../src/domain/survey.ts";
import type {
  ParentSessions,
  PoolSessionStateName,
  ResultInputs,
  ScoutTaskSessions,
} from "../../src/server/ports.ts";

type Entry = { id: SessionId; state: PoolSessionStateName };

/** In-memory scout task sessions; `closed` records `close` calls and marks the session closed. */
export class FakeScoutTaskSessions implements ScoutTaskSessions {
  readonly #tasks = new Map<string, Entry[]>();
  readonly closeCalls: SessionId[] = [];
  /** Task ids whose `ofTask` throws. */
  readonly failing = new Set<string>();

  set(taskId: string, sessions: readonly Entry[]): void {
    this.#tasks.set(
      taskId,
      sessions.map((s) => ({ ...s })),
    );
  }

  stateOf(id: SessionId): PoolSessionStateName | undefined {
    for (const list of this.#tasks.values()) {
      const found = list.find((s) => s.id === id);
      if (found !== undefined) return found.state;
    }
    return undefined;
  }

  ofTask(q: { taskId: string; subject: SurveySubject }): Promise<readonly Entry[]> {
    if (this.failing.has(q.taskId)) return Promise.reject(new Error("sessions unavailable"));
    return Promise.resolve((this.#tasks.get(q.taskId) ?? []).map((s) => ({ ...s })));
  }

  close(id: SessionId): Promise<void> {
    this.closeCalls.push(id);
    for (const list of this.#tasks.values()) {
      for (const s of list) if (s.id === id) s.state = "closed";
    }
    return Promise.resolve();
  }
}

/** In-memory parent sessions: one settable holder per dispatcher; none stands for a closed subject. */
export class FakeParentSessions implements ParentSessions {
  readonly #holders = new Map<SessionId, SessionId>();

  set(dispatcher: SessionId, holder: SessionId | undefined): void {
    if (holder === undefined) this.#holders.delete(dispatcher);
    else this.#holders.set(dispatcher, holder);
  }

  holderOf(dispatcher: SessionId): Promise<SessionId | undefined> {
    return Promise.resolve(this.#holders.get(dispatcher));
  }
}

export type QueuedResult = {
  projectId: ProjectId;
  sessionId: SessionId;
  text: string;
  idempotencyKey: string;
};

/** In-memory Input queue, idempotent by key. */
export class FakeResultInputs implements ResultInputs {
  readonly queued: QueuedResult[] = [];
  /** When set, `enqueue` throws it. */
  failWith: Error | undefined;

  enqueue(i: QueuedResult): Promise<void> {
    if (this.failWith !== undefined) return Promise.reject(this.failWith);
    if (!this.queued.some((q) => q.idempotencyKey === i.idempotencyKey)) this.queued.push({ ...i });
    return Promise.resolve();
  }

  of(sessionId: SessionId): readonly QueuedResult[] {
    return this.queued.filter((q) => q.sessionId === sessionId);
  }
}
