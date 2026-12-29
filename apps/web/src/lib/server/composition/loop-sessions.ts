import type { ChangeRepository } from "@livespec/changes";
import { ok, sameModel, type ChangeId, type ModelRef } from "@livespec/contracts";
import type { LoopOpenRequest, LoopSession, LoopSessions } from "@livespec/fix-loop";
import type { WorkerModel } from "@livespec/model-pools";
import type { ModelPools } from "@livespec/model-pools/server";
import type { SessionRecord, SessionRepository } from "@livespec/session-pool";
import type { OpenSessionRequest, SessionPool } from "@livespec/session-pool/server";
import type { MainSessionReader } from "./main-sessions-reader.ts";

export type LoopSessionsDeps = {
  readonly repo: Pick<SessionRepository, "find" | "listBySubject">;
  readonly changes: Pick<ChangeRepository, "get">;
  readonly mains: MainSessionReader;
  readonly models: () => Pick<ModelPools, "listModels">;
  readonly pool: () => Pick<
    SessionPool,
    | "open"
    | "enqueue"
    | "close"
    | "rest"
    | "reattach"
    | "setFixRoundEffort"
    | "isQuiet"
    | "recovered"
  >;
  /** Aborted when the fix loop is disposed. */
  readonly signal: AbortSignal;
};

/**
 * What `work` answers, or `stopped()` once the signal is aborted: only the disposal of the pool,
 * which follows that of the loop, ends an agent start that holds the session's chain.
 */
async function unlessStopped<T>(
  signal: AbortSignal,
  work: Promise<T>,
  stopped: () => T,
): Promise<T> {
  const aborted = Promise.withResolvers<T>();
  const stop = () => {
    try {
      aborted.resolve(stopped());
    } catch (error) {
      aborted.reject(error);
    }
  };
  if (signal.aborted) stop();
  signal.addEventListener("abort", stop, { once: true });
  try {
    return await Promise.race([work, aborted.promise]);
  } finally {
    signal.removeEventListener("abort", stop);
  }
}

const cutOff = (): never => {
  throw new Error("the fix loop is disposed");
};

function loopSessionOf(s: SessionRecord, models: readonly WorkerModel[]): LoopSession {
  const { model } = s;
  const tier = model === null ? undefined : models.find((m) => sameModel(m.ref, model))?.tier;
  return {
    id: s.id,
    state: s.state,
    ...(model ? { model } : {}),
    ...(tier ? { tier } : {}),
    ...(s.effort ? { effort: s.effort } : {}),
    ...(s.endReason === null ? {} : { endReason: s.endReason }),
  };
}

async function sessionsOfTask(
  d: LoopSessionsDeps,
  changeId: ChangeId,
  taskId: string,
): Promise<readonly LoopSession[]> {
  const stored = await d.repo.listBySubject({ kind: "change", id: changeId });
  const found = stored.filter((s) => s.taskId === taskId);
  if (found.length === 0) return [];
  const models = await d.models().listModels();
  return found.map((s) => loopSessionOf(s, models));
}

async function mainModelOf(d: LoopSessionsDeps, changeId: ChangeId): Promise<ModelRef | undefined> {
  const change = await d.changes.get(changeId);
  if (change?.state.stage !== "started") return undefined;
  const main = await d.mains.current(changeId);
  return main === undefined ? undefined : ((await d.repo.find(main))?.model ?? undefined);
}

const openRequestOf = ({ changeId, ...rest }: LoopOpenRequest): OpenSessionRequest => ({
  ...rest,
  subject: { kind: "change", id: changeId },
});

/**
 * Agent sessions of the pool. Stored facts are read from the session repository and the models
 * list, never through the pool; an Input is delivered in the background. Once the signal is
 * aborted, a session is not quiet and too busy to rest, and a reattach or an effort change
 * throws, all without waiting for the session's chain; a close still waits for it.
 */
export function loopSessionsOf(d: LoopSessionsDeps): LoopSessions {
  return {
    ofTask: (changeId, taskId) => sessionsOfTask(d, changeId, taskId),
    taskOf: async (s) => (await d.repo.find(s))?.taskId,
    mainModel: (changeId) => mainModelOf(d, changeId),
    open: (r) => d.pool().open(openRequestOf(r)),
    enqueue: async (s, { key, ...input }) => {
      const sent = await d
        .pool()
        .enqueue(s, { ...input, idempotencyKey: key }, undefined, { delivery: "background" });
      return sent.ok ? ok(undefined) : sent;
    },
    close: async (s) => {
      await d.pool().close(s);
    },
    rest: async (s) => {
      const resting = d.pool().rest(s);
      const rest = resting.then((r) =>
        !r.ok && r.error.code === "session-busy" ? "busy" : "done",
      );
      return unlessStopped<"done" | "busy">(d.signal, rest, () => "busy");
    },
    reattach: (s) => unlessStopped(d.signal, d.pool().reattach(s), cutOff),
    setFixRoundEffort: (s, fixRound) =>
      unlessStopped(d.signal, d.pool().setFixRoundEffort(s, fixRound), cutOff),
    isQuiet: (s) => unlessStopped(d.signal, d.pool().isQuiet(s), () => false),
    recovered: () => d.pool().recovered(),
  };
}
