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
  /** Commands running now: their single-flight response refreshes the board itself. */
  #running = 0;
  #latest: { id: string; token: string } | undefined;
  #now = $state(Date.now());
  #errors = $state<Readonly<Record<string, string>>>({});

  constructor(id: () => string) {
    this.#id = id;
    this.#view = $derived(getBoard(id()));
    this.#live = $derived(watchBoard(id()));
    $effect(() => {
      const token = this.#live.current;
      if (token === undefined) return;
      this.#latest = { id: id(), token };
      if (this.#running === 0) void this.#check(token);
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

  start = (changeId: string): Promise<void> => this.#run(changeId, "start");

  pause = (changeId: string): Promise<void> => this.#run(changeId, "pause");

  /** Re-reads the board when `token` shows it is behind; the stamp is the same on both sides. */
  async #check(token: string): Promise<void> {
    const query = getBoard(this.#id());
    try {
      const board = await query;
      if (isStale(board.version, token)) await query.refresh();
    } catch {
      // An unknown project rejects `loaded()` already; a failed refresh retries on the next token.
    }
  }

  async #run(changeId: string, action: BoardAction): Promise<void> {
    const id = this.#id();
    this.#errors = Object.fromEntries(
      Object.entries(this.#errors).filter(([key]) => key !== changeId),
    );
    const call = action === "start" ? startChange : pauseChange;
    this.#running++;
    try {
      await call({ projectId: id, changeId }).updates(
        getBoard(id).withOverride((board) => markPending(board, changeId, action)),
        watchBoard(id),
      );
    } catch (cause) {
      const message = cause instanceof Error ? cause.message : String(cause);
      this.#errors = { ...this.#errors, [changeId]: message };
    } finally {
      this.#running--;
      const latest = this.#latest;
      if (this.#running === 0 && latest?.id === this.#id()) void this.#check(latest.token);
    }
  }
}

export function useBoard(id: () => string): BoardHook {
  return new BoardState(id);
}
