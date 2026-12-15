import { getBoard, pauseChange, startChange, watchBoard } from "../remote/board.remote.ts";
import { isStale } from "../domain/stale.ts";
import { markPending } from "../domain/pending.ts";
import type { Board, BoardAction } from "../domain/types.ts";

const TICK_MS = 60_000;

export interface BoardHook {
  /** Resolves with the board; rejects with the 404 of an unknown project. */
  loaded(): Promise<Board>;
  /** Wall clock in ms, advanced every minute for the "since" labels. */
  readonly now: number;
  /** Message of the last refused action of a row. */
  error(changeId: string): string | undefined;
  start(changeId: string): Promise<void>;
  pause(changeId: string): Promise<void>;
}

class BoardState implements BoardHook {
  readonly #id: () => string;
  readonly #view: ReturnType<typeof getBoard>;
  readonly #live: ReturnType<typeof watchBoard>;
  #previous: string | undefined;
  /** The running command, if any: its single-flight response refreshes the board itself. */
  #inflight: Promise<void> | undefined;
  #now = $state(Date.now());
  #errors = $state<Readonly<Record<string, string>>>({});

  constructor(id: () => string) {
    this.#id = id;
    this.#view = $derived(getBoard(id()));
    this.#live = $derived(watchBoard(id()));
    $effect(() => {
      const token = this.#live.current;
      if (token === undefined) return;
      void this.#refreshIfStale(getBoard(id()), token);
    });
    $effect(() => {
      const timer = setInterval(() => {
        this.#now = Date.now();
      }, TICK_MS);
      return () => clearInterval(timer);
    });
  }

  get now(): number {
    return this.#now;
  }

  loaded = (): Promise<Board> => this.#view;

  error = (changeId: string): string | undefined => this.#errors[changeId];

  start = (changeId: string): Promise<void> => this.#track(this.#run(changeId, "start"));

  pause = (changeId: string): Promise<void> => this.#track(this.#run(changeId, "pause"));

  #track(run: Promise<void>): Promise<void> {
    this.#inflight = run;
    void run.finally(() => {
      if (this.#inflight === run) this.#inflight = undefined;
    });
    return run;
  }

  async #refreshIfStale(query: ReturnType<typeof getBoard>, token: string): Promise<void> {
    const previous = this.#previous;
    this.#previous = token;
    const covered = this.#inflight;
    try {
      await covered;
      const board = await query;
      // A token that arrived during a command and shows the version the command read is covered.
      const sameVersion = covered !== undefined && token.split("#")[0] === board.version;
      if (!sameVersion && isStale(board.version, token, previous)) await query.refresh();
    } catch {
      // An unknown project rejects `loaded()` already; nothing to refresh.
    }
  }

  async #run(changeId: string, action: BoardAction): Promise<void> {
    const id = this.#id();
    this.#errors = Object.fromEntries(
      Object.entries(this.#errors).filter(([key]) => key !== changeId),
    );
    const call = action === "start" ? startChange : pauseChange;
    try {
      await call({ projectId: id, changeId }).updates(
        getBoard(id).withOverride((board) => markPending(board, changeId, action)),
        watchBoard(id),
      );
    } catch (cause) {
      const message = cause instanceof Error ? cause.message : String(cause);
      this.#errors = { ...this.#errors, [changeId]: message };
    }
  }
}

export function useBoard(id: () => string): BoardHook {
  return new BoardState(id);
}
