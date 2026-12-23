import {
  domainError,
  err,
  ok,
  type Async,
  type ChangeId,
  type Effort,
  type ModelRef,
  type ModelTier,
  type SessionId,
} from "@livespec/contracts";
import type { LoopSession } from "../../src/domain/facts.ts";
import type { LoopInput, LoopOpenRequest, LoopSessions } from "../../src/server/ports.ts";
import { Faults } from "./faults.ts";

type Entry = {
  session: LoopSession;
  readonly taskId: string;
  readonly changeId: ChangeId;
  readonly inputs: LoopInput[];
  /** Waking Inputs no turn has read yet. */
  unread: number;
};
type Blocked = "no-model" | "no-sandbox";
type Ended = "closed" | "exited";

const isOver = (s: LoopSession) => s.state === "closed" || s.state === "failed";
const isBusy = (s: LoopSession) =>
  s.state === "pending" || s.state === "starting" || s.state === "running";

function listeners<A extends unknown[]>() {
  const all = new Set<(...args: A) => void>();
  return {
    add(f: (...args: A) => void): () => void {
      all.add(f);
      return () => void all.delete(f);
    },
    emit(...args: A): void {
      for (const f of all) f(...args);
    },
  };
}

/** In-memory pool sessions, kept by task; a waking Input starts a turn that `endTurn` ends. */
export class FakeLoopSessions implements LoopSessions {
  readonly faults = new Faults();
  readonly opened: LoopOpenRequest[] = [];
  readonly rested: SessionId[] = [];
  readonly closed: SessionId[] = [];
  readonly efforts: { sessionId: SessionId; fixRound: number }[] = [];
  /** What a session opened without a pin gets. */
  decided: { model: ModelRef; tier: ModelTier; effort: Effort } | undefined;
  main: ModelRef | undefined;
  /** What `recovered` answers. */
  recovery: Promise<void> = Promise.resolve();
  readonly #entries = new Map<SessionId, Entry>();
  readonly #turnEnds = listeners<[SessionId]>();
  readonly #blocks = listeners<[SessionId, Blocked]>();
  readonly #ends = listeners<[SessionId, Ended]>();

  onTurnEnded(f: (s: SessionId) => void): () => void {
    return this.#turnEnds.add(f);
  }

  onLaunchBlocked(f: (s: SessionId, reason: Blocked) => void): () => void {
    return this.#blocks.add(f);
  }

  /** Stands for the `session.ended` event. */
  onEnded(f: (s: SessionId, reason: Ended) => void): () => void {
    return this.#ends.add(f);
  }

  set(id: SessionId, patch: Partial<LoopSession>): void {
    const entry = this.#of(id);
    entry.session = { ...entry.session, ...patch };
  }

  stateOf(id: SessionId): LoopSession["state"] {
    return this.#of(id).session.state;
  }

  inputsOf(id: SessionId): readonly LoopInput[] {
    return this.#of(id).inputs;
  }

  /** Ends a turn; unread waking Inputs start the next one at once. */
  endTurn(id: SessionId): void {
    const entry = this.#of(id);
    const next = entry.unread > 0 ? "running" : "idle";
    entry.unread = 0;
    this.set(id, { state: next });
    this.#turnEnds.emit(id);
  }

  die(id: SessionId): void {
    this.set(id, { state: "failed", endReason: "exited" });
    this.#ends.emit(id, "exited");
  }

  block(id: SessionId, reason: Blocked): void {
    this.set(id, { state: "pending" });
    this.#blocks.emit(id, reason);
  }

  ofTask(changeId: ChangeId, taskId: string): Promise<readonly LoopSession[]> {
    return this.faults.run("ofTask", () =>
      [...this.#entries.values()]
        .filter((e) => e.changeId === changeId && e.taskId === taskId)
        .map((e) => e.session),
    );
  }

  taskOf(s: SessionId): Promise<string | undefined> {
    return this.faults.run("taskOf", () => this.#entries.get(s)?.taskId);
  }

  mainModel(): Promise<ModelRef | undefined> {
    return this.faults.run("mainModel", () => this.main);
  }

  open(r: LoopOpenRequest): Async<SessionId, string> {
    return this.faults.run("open", () => {
      const refused = this.faults.refusal("open");
      if (refused) return refused;
      if (!this.#entries.has(r.id)) this.#add(r);
      return ok(r.id);
    });
  }

  enqueue(s: SessionId, i: LoopInput): Async<void, string> {
    return this.faults.run("enqueue", () => {
      const refused = this.faults.refusal("enqueue");
      if (refused) return refused;
      const entry = this.#entries.get(s);
      if (entry === undefined || isOver(entry.session)) return this.#missing();
      if (entry.inputs.some((q) => q.key === i.key)) return ok(undefined);
      entry.inputs.push({ ...i });
      if (i.class === "notice") return ok(undefined);
      if (entry.session.state === "idle") this.set(s, { state: "running" });
      else entry.unread += 1;
      return ok(undefined);
    });
  }

  close(s: SessionId): Promise<void> {
    return this.faults.run("close", () => {
      this.closed.push(s);
      const entry = this.#entries.get(s);
      if (entry === undefined || isOver(entry.session)) return;
      this.set(s, { state: "closed", endReason: "closed" });
      this.#ends.emit(s, "closed");
    });
  }

  rest(s: SessionId): Promise<"done" | "busy"> {
    return this.faults.run("rest", () => {
      const { session } = this.#of(s);
      if (isBusy(session)) return "busy";
      this.rested.push(s);
      if (session.state === "idle") this.set(s, { state: "resting" });
      return "done";
    });
  }

  reattach(s: SessionId): Async<void, string> {
    return this.faults.run("reattach", () => {
      const refused = this.faults.refusal("reattach");
      if (refused) return refused;
      const entry = this.#entries.get(s);
      if (entry === undefined) return this.#missing();
      if (isOver(entry.session)) return err(domainError("unavailable", "the session is over"));
      if (entry.session.state === "resting") this.set(s, { state: "idle" });
      return ok(undefined);
    });
  }

  setFixRoundEffort(s: SessionId, fixRound: number): Async<void, string> {
    return this.faults.run("setFixRoundEffort", () => {
      const refused = this.faults.refusal("setFixRoundEffort");
      if (refused) return refused;
      if (!this.#entries.has(s)) return this.#missing();
      this.efforts.push({ sessionId: s, fixRound });
      this.set(s, { effort: "max" });
      return ok(undefined);
    });
  }

  isQuiet(s: SessionId): Promise<boolean> {
    return this.faults.run("isQuiet", () => {
      const entry = this.#of(s);
      return !isBusy(entry.session) && entry.unread === 0;
    });
  }

  recovered(): Promise<void> {
    return this.recovery;
  }

  #add(r: LoopOpenRequest): void {
    this.opened.push(r);
    const model = r.pin?.model ?? this.decided?.model;
    const tier = this.decided?.tier;
    const effort = r.pin?.effort ?? this.decided?.effort;
    this.#entries.set(r.id, {
      taskId: r.taskId,
      changeId: r.changeId,
      inputs: [],
      unread: 0,
      session: {
        id: r.id,
        state: "idle",
        ...(model ? { model } : {}),
        ...(tier ? { tier } : {}),
        ...(effort ? { effort } : {}),
      },
    });
  }

  #of(id: SessionId): Entry {
    const entry = this.#entries.get(id);
    if (entry === undefined) throw new Error(`unknown session ${id}`);
    return entry;
  }

  #missing() {
    return err(domainError("session-not-found", "the session does not exist"));
  }
}
