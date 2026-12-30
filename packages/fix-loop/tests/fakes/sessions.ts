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
  inputs: LoopInput[];
  /** Inputs of the running turn. */
  taken: LoopInput[];
  /** Inputs that wait for the next turn. */
  waiting: LoopInput[];
};
type Blocked = "no-model" | "no-sandbox";
type Ended = "closed" | "exited";

const isOver = (s: LoopSession) => s.state === "closed" || s.state === "failed";
const isBusy = (s: LoopSession) =>
  s.state === "pending" || s.state === "starting" || s.state === "running";
const wakes = (i: LoopInput) => i.class !== "notice";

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
  /** The highest level a fix round effort reaches. */
  highest: Effort = "max";
  /** Sees every new Input before it is queued. */
  onInput: ((s: SessionId, i: LoopInput) => void) | undefined;
  /** What `recovered` answers. */
  recovery: Promise<void> = Promise.resolve();
  readonly #entries = new Map<SessionId, Entry>();
  #held: { method: string | undefined; until: Promise<void> } | undefined;
  readonly #turnEnds = listeners<[SessionId]>();
  readonly #blocks = listeners<[SessionId, Blocked]>();
  readonly #ends = listeners<[SessionId, Ended]>();

  onTurnEnded(f: (s: SessionId) => void): () => void {
    return this.#turnEnds.add(f);
  }

  onLaunchBlocked(f: (s: SessionId, reason: Blocked) => void): () => void {
    return this.#blocks.add(f);
  }

  /**
   * Holds the calls that change a session, or only those of `method`, until the returned release
   * runs.
   */
  holdChain(method?: string): () => void {
    const { promise, resolve } = Promise.withResolvers<void>();
    this.#held = { method, until: promise };
    return () => resolve();
  }

  /** Stands for the `session.ended` event. */
  onEnded(f: (s: SessionId, reason: Ended) => void): () => void {
    return this.#ends.add(f);
  }

  set(id: SessionId, patch: Partial<LoopSession>): void {
    const entry = this.#of(id);
    entry.session = { ...entry.session, ...patch };
  }

  sessionOf(id: SessionId): LoopSession {
    return this.#of(id).session;
  }

  stateOf(id: SessionId): LoopSession["state"] {
    return this.#of(id).session.state;
  }

  inputsOf(id: SessionId): readonly LoopInput[] {
    return this.#of(id).inputs;
  }

  /** Ends a turn; waiting Inputs that wake start the next one at once. */
  endTurn(id: SessionId): void {
    const entry = this.#of(id);
    if (isOver(entry.session)) throw new Error(`session ${id} is over and has no turn`);
    const next = entry.waiting.some(wakes) ? "running" : "idle";
    entry.taken = next === "running" ? entry.waiting : [];
    entry.waiting = next === "running" ? [] : entry.waiting;
    this.set(id, { state: next });
    this.#turnEnds.emit(id);
  }

  /** Tells the turn listeners without a turn, as a late signal does. */
  endTurnSignal(id: SessionId): void {
    this.#turnEnds.emit(id);
  }

  /** Moves the Inputs no ended turn has read to a successor, but not its own task to another one. */
  transfer(from: SessionId, to: SessionId): void {
    const source = this.#of(from);
    const otherTask = source.taskId !== this.#of(to).taskId;
    const moved = [...source.taken, ...source.waiting].filter(
      (i) => !otherTask || !`${i.key}:`.includes(`:${source.taskId}:`),
    );
    source.inputs = source.inputs.filter((i) => !moved.includes(i));
    source.taken = [];
    source.waiting = [];
    for (const input of moved) this.#queue(to, input);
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
    return this.#chained("open", () => {
      const refused = this.faults.refusal("open");
      if (refused) return refused;
      if (this.#entries.has(r.id)) return ok(r.id);
      this.#add(r);
      if (r.follows !== undefined) this.transfer(r.follows, r.id);
      return ok(r.id);
    });
  }

  enqueue(s: SessionId, i: LoopInput): Async<void, string> {
    return this.#chained("enqueue", () => {
      const refused = this.faults.refusal("enqueue");
      if (refused) return refused;
      const entry = this.#entries.get(s);
      if (entry === undefined || isOver(entry.session)) return this.#missing();
      if (this.#keys().has(i.key)) return ok(undefined);
      this.onInput?.(s, i);
      this.#queue(s, { ...i });
      return ok(undefined);
    });
  }

  close(s: SessionId): Promise<void> {
    return this.#chained("close", () => {
      this.closed.push(s);
      const entry = this.#entries.get(s);
      if (entry === undefined || isOver(entry.session)) return;
      this.set(s, { state: "closed", endReason: "closed" });
      this.#ends.emit(s, "closed");
    });
  }

  rest(s: SessionId): Promise<"done" | "busy"> {
    return this.#chained("rest", () => {
      const { session } = this.#of(s);
      if (isBusy(session)) return "busy";
      this.rested.push(s);
      if (session.state === "idle") this.set(s, { state: "resting" });
      return "done";
    });
  }

  reattach(s: SessionId): Async<void, string> {
    return this.#chained("reattach", () => {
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
    return this.#chained("setFixRoundEffort", () => {
      const refused = this.faults.refusal("setFixRoundEffort");
      if (refused) return refused;
      const entry = this.#entries.get(s);
      if (entry === undefined) return this.#missing();
      if (isBusy(entry.session)) return err(domainError("session-busy", "the session is not idle"));
      this.efforts.push({ sessionId: s, fixRound });
      this.set(s, { effort: this.highest });
      return ok(undefined);
    });
  }

  isQuiet(s: SessionId): Promise<boolean> {
    return this.#chained("isQuiet", () => {
      const entry = this.#of(s);
      return !isBusy(entry.session) && !entry.waiting.some(wakes);
    });
  }

  recovered(): Promise<void> {
    return this.recovery;
  }

  #keys(): ReadonlySet<string> {
    return new Set([...this.#entries.values()].flatMap((e) => e.inputs.map((i) => i.key)));
  }

  /** A waking Input starts the turn of an idle session; any other waits. */
  #queue(id: SessionId, input: LoopInput): void {
    const entry = this.#of(id);
    entry.inputs.push(input);
    if (entry.session.state !== "idle" || !wakes(input)) {
      entry.waiting.push(input);
      return;
    }
    this.set(id, { state: "running" });
    entry.taken = [...entry.waiting, input];
    entry.waiting = [];
  }

  async #chained<T>(method: string, work: () => T): Promise<T> {
    const held = this.#held;
    if (held !== undefined && (held.method ?? method) === method) await held.until;
    return this.faults.run(method, work);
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
      taken: [],
      waiting: [],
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
