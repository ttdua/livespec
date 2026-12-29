import {
  ok,
  type Async,
  type Clock,
  type Logger,
  type SessionId,
  type ShapingId,
} from "@livespec/contracts";
import type { InputQueue, NewInput } from "@livespec/inputs";
import { planReplacement } from "../domain/replacement-budget.ts";
import { errorName } from "../error-name.ts";
import type { SessionRecord, SessionRepository } from "../store/index.ts";
import { createDelayedRuns, type DelayedRuns } from "./delayed-runs.ts";
import type { OpenSessionRequest, PoolTimers, SessionPool, SessionPoolErrorCode } from "./deps.ts";

/** A Shaping session is replaced after failures without a finished turn only up to this run. */
export const SHAPING_FAILURE_CAP = 3;

/** Starts the key of every context Input of a Shaping, whatever its session. */
const contextKeyPrefix = (shapingId: ShapingId): string => `shaping:${shapingId}:context:`;

/**
 * The key of the context Input written for a session of a Shaping; `covers` is the highest
 * sequence number of the sources the context holds.
 */
export const shapingContextKey = (
  shapingId: ShapingId,
  sessionId: SessionId,
  covers: number,
): string => `${contextKeyPrefix(shapingId)}${sessionId}:${covers}`;

/** The key of the Input of one later source; it names no session. */
export const shapingSourceKey = (shapingId: ShapingId, seq: number): string =>
  `shaping:${shapingId}:source:${seq}`;

type ShapingSessionAnswer = {
  request: OpenSessionRequest;
  context: string;
  /** The highest sequence number of the sources the context holds; 0 without sources. */
  covers: number;
  sources: readonly { seq: number; class: "instruction" | "signal"; text: string }[];
};

/** What the pool knows of a Shaping: its session's open request, context text and sources. */
export type ShapingSessionSource = {
  /** `undefined` when the Shaping cannot have a session (not active, project unreadable). */
  read(shapingId: ShapingId): Promise<ShapingSessionAnswer | undefined>;
};

type EnsureOutcome = "opened" | "live" | "none";

export type ShapingSessions = {
  /**
   * Gives the Shaping its session. `opened`: a session was opened or replaced. `live`: one was
   * already pending, starting, idle or running. `none`: no session was opened, also while a
   * replacement waits for its delay or its budget is spent; a pending one may be stored all the
   * same, when its handoff could not be queued. `retry` opens one at once, whatever the failure
   * cap, the delay and the budget say.
   */
  ensure(shapingId: ShapingId, opts?: { retry?: boolean }): Promise<EnsureOutcome>;
  close(shapingId: ShapingId): Promise<void>;
  /** Cancels every waiting replacement; nothing is scheduled afterwards. */
  dispose(): void;
};

export type ShapingSessionsDeps = {
  readonly pool: Pick<SessionPool, "open" | "replace" | "close" | "enqueue">;
  readonly repo: Pick<SessionRepository, "listBySubject">;
  readonly queue: Pick<InputQueue, "list">;
  readonly source: ShapingSessionSource;
  readonly logger: Logger;
  /** The instant the replacement delay and budget are measured at. */
  readonly clock: Clock;
  /** Waits out the delay of a replacement. */
  readonly timers: PoolTimers;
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

async function settle(p: Promise<unknown>): Promise<void> {
  try {
    await p;
  } catch {
    // the caller of `serial` sees the failure; the chain only waits
  }
}

/**
 * The highest source number the contexts behind `keys` hold, or `undefined` without a context
 * key. A key may name a predecessor, whose unread context moved here; one written before sources
 * were numbered covers none.
 */
function coveredBy(shapingId: ShapingId, keys: readonly string[]): number | undefined {
  const prefix = contextKeyPrefix(shapingId);
  const covered = keys
    .filter((key) => key.startsWith(prefix))
    .map((key) => Number(/^[^:]+:(\d+)$/.exec(key.slice(prefix.length))?.[1] ?? 0));
  return covered.length === 0 ? undefined : Math.max(...covered);
}

/**
 * Gives `session` the context once, then every source numbered above what its context covers.
 * Without a context no source is sent: the next ensure sends both. Does not wait for the agent.
 */
async function deliverSources(
  deps: Pick<ShapingSessionsDeps, "pool" | "queue" | "logger">,
  shapingId: ShapingId,
  session: SessionId,
  answer: ShapingSessionAnswer,
): Promise<void> {
  const held = (await deps.queue.list({ sessionId: session })).map((i) => i.idempotencyKey);
  const send = (input: Pick<NewInput, "class" | "text" | "idempotencyKey">) =>
    deps.pool.enqueue(session, { projectId: answer.request.projectId, ...input }, undefined, {
      delivery: "background",
    });

  let covers = coveredBy(shapingId, held);
  if (covers === undefined) {
    const queued = await send({
      class: "instruction",
      text: answer.context,
      idempotencyKey: shapingContextKey(shapingId, session, answer.covers),
    });
    if (!queued.ok) {
      deps.logger.warn("shaping context not enqueued", {
        shapingId,
        sessionId: session,
        error: queued.error.code,
      });
      return;
    }
    covers = answer.covers;
  }

  for (const source of answer.sources.toSorted((a, b) => a.seq - b.seq)) {
    const key = shapingSourceKey(shapingId, source.seq);
    if (source.seq <= covers || held.includes(key)) continue;
    const queued = await send({ class: source.class, text: source.text, idempotencyKey: key });
    if (!queued.ok) {
      deps.logger.warn("shaping source not enqueued", {
        shapingId,
        sessionId: session,
        seq: source.seq,
        error: queued.error.code,
      });
    }
  }
}

/**
 * Whether the replacement delay and budget let the next session of a Shaping open now. A spent
 * budget is logged; a delay still running arms `later` for when it has passed.
 */
function admitReplacement(
  deps: Pick<ShapingSessionsDeps, "clock" | "logger">,
  delayed: DelayedRuns<ShapingId>,
  shapingId: ShapingId,
  rows: readonly SessionRecord[],
  later: () => void,
): boolean {
  const plan = planReplacement(rows, deps.clock.now());
  if (plan.kind === "spent") {
    deps.logger.error("shaping session replacement budget spent", {
      shapingId,
      count: plan.count,
      windowMs: plan.windowMs,
    });
  }
  if (plan.kind === "wait") delayed.arm(shapingId, plan.ms, later);
  return plan.kind === "open";
}

/** Shaping sessions over the pool; `ensure` and `close` run one at a time per Shaping. */
export function createShapingSessions(deps: ShapingSessionsDeps): ShapingSessions {
  const { pool, repo, source, logger } = deps;
  const chains = new Map<ShapingId, Promise<void>>();
  const delayed = createDelayedRuns<ShapingId>(deps.timers);

  function serial<T>(id: ShapingId, work: () => Promise<T>): Promise<T> {
    const run = (chains.get(id) ?? Promise.resolve()).then(work);
    const tail = settle(run);
    chains.set(id, tail);
    void tail.finally(() => {
      if (chains.get(id) === tail) chains.delete(id);
    });
    return run;
  }

  const ensure = (id: ShapingId, retry: boolean): Promise<EnsureOutcome> =>
    serial(id, () => doEnsure(id, retry));

  function ensureLater(id: ShapingId): void {
    ensure(id, false).catch((e: unknown) => {
      logger.error("shaping session replacement failed", { shapingId: id, error: errorName(e) });
    });
  }

  async function openOrReplace(
    request: OpenSessionRequest,
    latest: SessionId | undefined,
  ): Async<SessionId, SessionPoolErrorCode> {
    if (latest === undefined) return pool.open(request);
    const replaced = await pool.replace(latest);
    return replaced.ok ? ok(replaced.value.session) : replaced;
  }

  async function openNext(
    id: ShapingId,
    rows: readonly SessionRecord[],
    retry: boolean,
  ): Promise<EnsureOutcome> {
    const run = failureRun(rows);
    if (run >= SHAPING_FAILURE_CAP && !retry) {
      logger.error("shaping session failure cap reached", { shapingId: id, count: run });
      return "none";
    }
    if (!retry && !admitReplacement(deps, delayed, id, rows, () => ensureLater(id))) {
      return "none";
    }
    const latest = rows.at(-1);
    const answer = await source.read(id);
    if (answer === undefined) return "none";
    const opened = await openOrReplace(answer.request, latest?.id);
    if (!opened.ok) {
      logger.warn("shaping session not opened", { shapingId: id, error: opened.error.code });
      return "none";
    }
    await deliverSources(deps, id, opened.value, answer);
    return "opened";
  }

  async function doEnsure(id: ShapingId, retry: boolean): Promise<EnsureOutcome> {
    const rows = (await repo.listBySubject({ kind: "shaping", id })).filter(
      (r) => r.role === "shaping",
    );
    delayed.cancel(id);
    const live = rows.findLast(isLive);
    if (live === undefined) return openNext(id, rows, retry);
    const answer = await source.read(id);
    if (answer !== undefined) await deliverSources(deps, id, live.id, answer);
    return "live";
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
    delayed.cancel(id);
    const rows = (await repo.listBySubject({ kind: "shaping", id })).filter(isLive);
    for (const r of rows) await stop(id, r.id);
  }

  return {
    ensure: (id, opts) => ensure(id, opts?.retry === true),
    close: (id) => serial(id, () => doClose(id)),
    dispose: () => delayed.dispose(),
  };
}
