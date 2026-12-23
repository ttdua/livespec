import type { SessionId } from "@livespec/contracts";

/** One `create` or `resume` whose session is not open yet; it can be ended at any time. */
export class SessionStart {
  #ended = false;
  #stop: (() => Promise<void>) | undefined;

  /** Whether the start was ended; it must not start a process or open its session any more. */
  get ended(): boolean {
    return this.#ended;
  }

  /** Sets what `end` runs to stop the agent process; call it in the turn that spawns the process. */
  stopWith(stop: () => Promise<void>): void {
    this.#stop = stop;
  }

  /** Ends the start; resolves once its process, if any, is stopped. */
  async end(): Promise<void> {
    this.#ended = true;
    await this.#stop?.();
  }
}

/** The starts in progress, at most one per session. */
export class SessionStarts {
  readonly #starts = new Map<SessionId, SessionStart>();

  has(id: SessionId): boolean {
    return this.#starts.has(id);
  }

  /** Registers the start of a session that has none. */
  claim(id: SessionId): SessionStart {
    const start = new SessionStart();
    this.#starts.set(id, start);
    return start;
  }

  /** Forgets `start`; a later start of the same session stays. */
  release(id: SessionId, start: SessionStart): void {
    if (this.#starts.get(id) === start) this.#starts.delete(id);
  }

  /** Ends the start of the session, which can then be started again; `false` when there is none. */
  async end(id: SessionId): Promise<boolean> {
    const start = this.#starts.get(id);
    if (start === undefined) return false;
    await start.end();
    this.release(id, start);
    return true;
  }

  async endAll(): Promise<void> {
    await Promise.all([...this.#starts.keys()].map((id) => this.end(id)));
  }
}
