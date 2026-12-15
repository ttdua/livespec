import type { Logger, SessionId, ShapingId } from "@livespec/contracts";
import type { InputQueue } from "@livespec/inputs";
import type { SessionRecord, SessionRepository } from "../store/index.ts";
import type { OpenSessionRequest, SessionPool } from "./deps.ts";

/** A Shaping session is replaced after failures without a finished turn only up to this run. */
export const SHAPING_FAILURE_CAP = 3;

/** The key of the context Input of a session of a Shaping. */
export const shapingContextKey = (shapingId: ShapingId, sessionId: SessionId): string =>
  `shaping:${shapingId}:context:${sessionId}`;

/** What the pool knows of a Shaping: the open request of its session and its context text. */
export type ShapingSessionSource = {
  /** `undefined` when the Shaping cannot have a session (not active, project unreadable). */
  read(
    shapingId: ShapingId,
    generation: number,
  ): Promise<{ request: OpenSessionRequest; context: string } | undefined>;
};

export type ShapingSessions = {
  ensure(shapingId: ShapingId, opts?: { retry?: boolean }): Promise<void>;
  close(shapingId: ShapingId): Promise<void>;
};

export type ShapingSessionsDeps = {
  readonly pool: Pick<SessionPool, "open" | "replace" | "close" | "enqueue">;
  readonly repo: Pick<SessionRepository, "listBySubject">;
  readonly queue: Pick<InputQueue, "list">;
  readonly source: ShapingSessionSource;
  readonly logger: Logger;
};

const LIVE = ["pending", "starting", "idle", "running"];

const isLive = (r: SessionRecord): boolean => LIVE.includes(r.state);

/** Failed sessions without a finished turn, newest generation first, up to the first other one. */
function failureRun(rows: readonly SessionRecord[]): number {
  let run = 0;
  for (const r of rows.toReversed()) {
    if (r.state !== "failed" || r.warmUntil !== null) break;
    run++;
  }
  return run;
}

async function settle(p: Promise<void>): Promise<void> {
  try {
    await p;
  } catch {
    // the caller of `serial` sees the failure; the chain only waits
  }
}

const errorName = (e: unknown): string => (e instanceof Error ? e.name : typeof e);

/** Shaping sessions over the pool; `ensure` and `close` run one at a time per Shaping. */
export function createShapingSessions(deps: ShapingSessionsDeps): ShapingSessions {
  const { pool, repo, queue, source, logger } = deps;
  const chains = new Map<ShapingId, Promise<void>>();

  function serial(id: ShapingId, work: () => Promise<void>): Promise<void> {
    const run = (chains.get(id) ?? Promise.resolve()).then(work);
    const tail = settle(run);
    chains.set(id, tail);
    void tail.finally(() => {
      if (chains.get(id) === tail) chains.delete(id);
    });
    return run;
  }

  async function enqueueContext(
    id: ShapingId,
    session: SessionId,
    answer: { request: OpenSessionRequest; context: string },
  ): Promise<void> {
    const held = await queue.list({ sessionId: session }, { states: ["queued", "delivered"] });
    const prefix = `shaping:${id}:context:`;
    if (held.some((i) => i.idempotencyKey.startsWith(prefix))) return;
    const queued = await pool.enqueue(session, {
      projectId: answer.request.projectId,
      class: "instruction",
      text: answer.context,
      idempotencyKey: shapingContextKey(id, session),
    });
    if (!queued.ok) {
      logger.warn("shaping context not enqueued", {
        shapingId: id,
        sessionId: session,
        error: queued.error.code,
      });
    }
  }

  async function openNext(
    id: ShapingId,
    rows: readonly SessionRecord[],
    retry: boolean,
  ): Promise<void> {
    const run = failureRun(rows);
    if (run >= SHAPING_FAILURE_CAP && !retry) {
      logger.error("shaping session failure cap reached", { shapingId: id, count: run });
      return;
    }
    const latest = rows.at(-1);
    const generation = Math.max(0, ...rows.map((r) => r.generation ?? 0)) + 1;
    const answer = await source.read(id, generation);
    if (answer === undefined) return;
    const opened =
      latest === undefined
        ? await pool.open(answer.request)
        : await pool.replace(latest.id, generation);
    if (!opened.ok) {
      logger.warn("shaping session not opened", { shapingId: id, error: opened.error.code });
      return;
    }
    await enqueueContext(id, opened.value, answer);
  }

  async function doEnsure(id: ShapingId, retry: boolean): Promise<void> {
    const rows = (await repo.listBySubject({ kind: "shaping", id })).filter(
      (r) => r.role === "shaping",
    );
    const live = rows.findLast(isLive);
    if (live === undefined) return openNext(id, rows, retry);
    const answer = await source.read(id, live.generation ?? 1);
    if (answer !== undefined) await enqueueContext(id, live.id, answer);
  }

  async function stop(id: ShapingId, session: SessionId): Promise<void> {
    try {
      const closed = await pool.close(session);
      if (!closed.ok) {
        logger.warn("shaping session not closed", {
          shapingId: id,
          sessionId: session,
          error: closed.error.code,
        });
      }
    } catch (e) {
      logger.warn("shaping session not closed", {
        shapingId: id,
        sessionId: session,
        error: errorName(e),
      });
    }
  }

  async function doClose(id: ShapingId): Promise<void> {
    const rows = (await repo.listBySubject({ kind: "shaping", id })).filter(isLive);
    for (const r of rows) await stop(id, r.id);
  }

  return {
    ensure: (id, opts) => serial(id, () => doEnsure(id, opts?.retry === true)),
    close: (id) => serial(id, () => doClose(id)),
  };
}
