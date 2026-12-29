import { domainError } from "../../../src/kernel/errors.ts";
import type { InputId, SessionId } from "../../../src/kernel/ids.ts";
import { ZERO_USAGE, type TokenUsage } from "../../../src/kernel/records.ts";
import { err, ok, type Async } from "../../../src/kernel/result.ts";
import type { Effort } from "../../../src/kernel/values.ts";
import type {
  AgentSessionErrorCode,
  AgentSessionPort,
  CreateSessionRequest,
  DeliverResult,
  InputDelivery,
  SessionHandle,
  SessionState,
  SessionUpdate,
} from "../../../src/ports/agent-session/port.ts";

type Entry = {
  state: SessionState;
  effort: Effort;
  readonly agentSessionId: string;
  request: CreateSessionRequest;
  readonly results: Map<InputId, DeliverResult>;
  readonly delivered: InputDelivery[];
  readonly preambles: (string | undefined)[];
  preambleSent: boolean;
  readonly listeners: Set<(u: SessionUpdate) => void>;
};

const notFound = (id: SessionId) =>
  err(domainError<AgentSessionErrorCode>("not-found", `Unknown session ${id}`));
const closedError = (id: SessionId) =>
  err(domainError<AgentSessionErrorCode>("closed", `Session ${id} is closed`));
const alreadyExists = (id: SessionId) =>
  err(domainError<AgentSessionErrorCode>("failed", `Session ${id} already exists`));

/**
 * Deterministic `AgentSessionPort`: starts and deliveries complete at once unless held, turns end
 * only through `finishTurn`; updates are synchronous.
 */
export class ScriptedAgentSession implements AgentSessionPort {
  readonly #sessions = new Map<SessionId, Entry>();
  /** The held starts, each with the call that ends it. */
  readonly #starting = new Map<SessionId, () => void>();
  #hold: Promise<void> | undefined;
  /** The held deliveries, each with the call that rejects it. */
  readonly #delivering = new Map<SessionId, Set<() => void>>();
  #holdDeliveries: Promise<void> | undefined;

  /**
   * Later `create` and `resume` calls stay pending until their session is closed (they fail with
   * `closed`) or the returned function lets them go.
   */
  holdStarts(): () => void {
    const gate = Promise.withResolvers<void>();
    this.#hold = gate.promise;
    return () => {
      this.#hold = undefined;
      gate.resolve();
    };
  }

  /**
   * Later `deliver` calls stay pending until their session is closed (they fail with `closed`) or
   * the returned function lets them go.
   */
  holdDeliveries(): () => void {
    const gate = Promise.withResolvers<void>();
    this.#holdDeliveries = gate.promise;
    return () => {
      this.#holdDeliveries = undefined;
      gate.resolve();
    };
  }

  /** Whether a held `create` or `resume` of the session is pending. */
  isStarting(id: SessionId): boolean {
    return this.#starting.has(id);
  }

  async create(req: CreateSessionRequest): Async<SessionHandle, AgentSessionErrorCode> {
    if (this.#starting.has(req.sessionId)) return alreadyExists(req.sessionId);
    if (this.#hold !== undefined && !(await this.#released(req.sessionId, this.#hold))) {
      return closedError(req.sessionId);
    }
    return this.#open(req, `agent-${req.sessionId}`);
  }

  async resume(
    req: CreateSessionRequest & { readonly agentSessionId: string },
  ): Async<SessionHandle, AgentSessionErrorCode> {
    if (this.#starting.has(req.sessionId)) return alreadyExists(req.sessionId);
    if (this.#hold !== undefined && !(await this.#released(req.sessionId, this.#hold))) {
      return closedError(req.sessionId);
    }
    const existing = this.#sessions.get(req.sessionId);
    if (existing?.state === "closed") {
      existing.state = "idle";
      existing.effort = req.effort;
      existing.request = req;
      existing.preambleSent = true; // a resumed session never receives the preamble again
      return ok({ sessionId: req.sessionId, agentSessionId: existing.agentSessionId });
    }
    const opened = await this.#open(req, req.agentSessionId);
    const entry = this.#sessions.get(req.sessionId);
    if (opened.ok && entry) entry.preambleSent = true;
    return opened;
  }

  async deliver(id: SessionId, input: InputDelivery): Async<DeliverResult, AgentSessionErrorCode> {
    const entry = this.#sessions.get(id);
    if (!entry) return notFound(id);
    if (entry.state === "closed") return closedError(id);
    const hold = this.#holdDeliveries;
    if (hold !== undefined && !(await this.#delivery(id, hold))) return closedError(id);
    const first = entry.results.get(input.inputId);
    if (first !== undefined) return ok(first);
    const result: DeliverResult = entry.state === "idle" ? "started" : "steered";
    entry.results.set(input.inputId, result); // stored before any update is emitted
    entry.delivered.push({ ...input });
    entry.preambles.push(entry.preambleSent ? undefined : entry.request.preamble);
    entry.preambleSent = true;
    if (result === "started") {
      entry.state = "running";
      this.#emit(entry, { kind: "turn-started", inputIds: [input.inputId] });
    }
    return ok(result);
  }

  async setEffort(id: SessionId, effort: Effort): Async<void, AgentSessionErrorCode> {
    const entry = this.#sessions.get(id);
    if (!entry) return notFound(id);
    if (entry.state === "closed") return closedError(id);
    entry.effort = effort;
    return ok(undefined);
  }

  async interrupt(id: SessionId): Async<void, AgentSessionErrorCode> {
    const entry = this.#sessions.get(id);
    if (!entry) return notFound(id);
    if (entry.state === "closed") return closedError(id);
    if (entry.state === "running") this.#endTurn(entry, "interrupted", ZERO_USAGE);
    return ok(undefined);
  }

  async close(id: SessionId): Async<void, AgentSessionErrorCode> {
    const endStart = this.#starting.get(id);
    if (endStart !== undefined) {
      endStart();
      return ok(undefined);
    }
    const entry = this.#sessions.get(id);
    if (!entry) return notFound(id);
    for (const reject of this.#delivering.get(id) ?? []) reject();
    if (entry.state === "closed") return ok(undefined);
    if (entry.state === "running") this.#endTurn(entry, "interrupted", ZERO_USAGE);
    entry.state = "closed";
    this.#emit(entry, { kind: "exited", code: 0 });
    return ok(undefined);
  }

  async state(id: SessionId): Async<SessionState, AgentSessionErrorCode> {
    const entry = this.#sessions.get(id);
    return entry ? ok(entry.state) : notFound(id);
  }

  subscribe(id: SessionId, listener: (u: SessionUpdate) => void): () => void {
    const entry = this.#sessions.get(id);
    entry?.listeners.add(listener);
    return () => {
      entry?.listeners.delete(listener);
    };
  }

  /** Completes the running turn; no-op on an idle or closed session. */
  finishTurn(id: SessionId, usage: TokenUsage = ZERO_USAGE): void {
    const entry = this.#require(id);
    if (entry.state === "running") this.#endTurn(entry, "completed", usage);
  }

  /** Forwards a scripted update to the session's subscribers. */
  emit(id: SessionId, update: SessionUpdate): void {
    this.#emit(this.#require(id), update);
  }

  /** The request the session was last created or resumed with. */
  requestOf(id: SessionId): CreateSessionRequest | undefined {
    return this.#sessions.get(id)?.request;
  }

  delivered(id: SessionId): readonly InputDelivery[] {
    return (this.#sessions.get(id)?.delivered ?? []).map((d) => ({ ...d }));
  }

  /** One entry per received Input: the preamble it came with, `undefined` for none. */
  receivedPreambles(id: SessionId): readonly (string | undefined)[] {
    return [...(this.#sessions.get(id)?.preambles ?? [])];
  }

  /** Waits for the hold; `false` when the session was closed first. */
  async #released(id: SessionId, hold: Promise<void>): Promise<boolean> {
    const closed = Promise.withResolvers<boolean>();
    this.#starting.set(id, () => {
      this.#starting.delete(id);
      closed.resolve(false);
    });
    const released = await Promise.race([hold.then(() => true), closed.promise]);
    if (released) this.#starting.delete(id);
    return released;
  }

  /** Waits for the hold; `false` when the session was closed first. */
  async #delivery(id: SessionId, hold: Promise<void>): Promise<boolean> {
    const closed = Promise.withResolvers<boolean>();
    const rejects = this.#delivering.get(id) ?? new Set();
    this.#delivering.set(id, rejects);
    const reject = () => closed.resolve(false);
    rejects.add(reject);
    const released = await Promise.race([hold.then(() => true), closed.promise]);
    rejects.delete(reject);
    return released;
  }

  #open(
    req: CreateSessionRequest,
    agentSessionId: string,
  ): Async<SessionHandle, AgentSessionErrorCode> {
    if (this.#sessions.has(req.sessionId)) {
      return Promise.resolve(alreadyExists(req.sessionId));
    }
    this.#sessions.set(req.sessionId, {
      state: "idle",
      effort: req.effort,
      agentSessionId,
      request: req,
      results: new Map(),
      delivered: [],
      preambles: [],
      preambleSent: false,
      listeners: new Set(),
    });
    return Promise.resolve(ok({ sessionId: req.sessionId, agentSessionId }));
  }

  #endTurn(entry: Entry, reason: "completed" | "interrupted", usage: TokenUsage): void {
    entry.state = "idle";
    this.#emit(entry, { kind: "turn-ended", reason, usage });
  }

  #emit(entry: Entry, update: SessionUpdate): void {
    for (const listener of entry.listeners) listener(update);
  }

  #require(id: SessionId): Entry {
    const entry = this.#sessions.get(id);
    if (!entry) throw new Error(`Unknown session ${id}`);
    return entry;
  }
}
