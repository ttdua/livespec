import { domainError, err, type SessionId, type ShapingId } from "@livespec/contracts";
import {
  createShapingSessions,
  type ShapingSessions,
  type ShapingSessionsDeps,
} from "../../src/server/shaping-sessions.ts";
import { manualTimers, type Bed, type ManualTimers } from "../testing/index.ts";
import { SHAPING, shapingRequest, stateOf, until } from "../testing/support.ts";

// Shaping sessions launch on deep models, scouts on basic ones.
export const BED = {
  models: [
    { id: "model-a", tier: "deep" as const },
    { id: "model-b", tier: "basic" as const },
  ],
};

type Read = { id: ShapingId; generation: number };

type Answer = NonNullable<Awaited<ReturnType<ShapingSessionsDeps["source"]["read"]>>>;

/** What the test source answers; tests change it between ensures. */
type Answers = { none: boolean; covers: number; sources: Answer["sources"][number][] };

export const sourceAt = (seq: number): Answers["sources"][number] => ({
  seq,
  class: "signal",
  text: `source ${seq}`,
});

/** A source stored after the last read: the next context would hold it too. */
export function addSource(answers: Answers, source = sourceAt(answers.sources.length + 1)): void {
  answers.sources.push(source);
  answers.covers = source.seq;
}

/** The service over the bed, on its own timers: a tick never runs the pool's. */
export function setup(bed: Bed, over: Partial<ShapingSessionsDeps> = {}, gate?: Promise<void>) {
  const reads: Read[] = [];
  const answers: Answers = { none: false, covers: 0, sources: [] };
  const timers = manualTimers();
  const sessions: ShapingSessions = createShapingSessions({
    pool: bed.pool,
    repo: bed.repo,
    queue: bed.queue,
    logger: bed.logger,
    clock: bed.clock,
    timers,
    source: {
      async read(id, generation) {
        reads.push({ id, generation });
        if (gate !== undefined) await gate;
        if (answers.none) return undefined;
        const { covers, sources } = answers;
        return {
          request: shapingRequest({
            subject: { kind: "shaping", id },
            taskId: `shaping:${id}`,
            generation,
          }),
          context: "ctx",
          covers,
          sources: [...sources],
        };
      },
    },
    ...over,
  });
  return { sessions, reads, answers, timers };
}

export const rows = async (bed: Bed, id: ShapingId = SHAPING) =>
  (await bed.repo.listBySubject({ kind: "shaping", id })).filter((r) => r.role === "shaping");

export const inputsOf = (bed: Bed, id: SessionId) =>
  bed.queue.list({ sessionId: id }, { states: ["queued", "delivered", "read", "acknowledged"] });

export const keysOf = async (bed: Bed, id: SessionId) =>
  (await inputsOf(bed, id)).map((i) => i.idempotencyKey);

export const sourceTextsOf = async (bed: Bed, id: SessionId) =>
  (await inputsOf(bed, id))
    .filter((i) => i.idempotencyKey.startsWith(`shaping:${SHAPING}:source:`))
    .map((i) => i.text);

export const contextKeysOf = async (bed: Bed, id: SessionId) =>
  (await keysOf(bed, id)).filter((k) => k.startsWith(`shaping:${SHAPING}:context:`));

/** Waits until the session has read its context, which starts its first turn. */
export const contextRead = (bed: Bed, id: SessionId) =>
  until(async () => (await inputsOf(bed, id)).some((i) => i.text === "ctx" && i.state === "read"));

export const exit = async (bed: Bed, id: SessionId) => {
  bed.port.emit(id, { kind: "exited", code: 1 });
  await until(async () => (await stateOf(bed, id)) === "failed");
};

/** Finishes the running turn of the session, then lets its agent exit. */
export async function workAndExit(bed: Bed, id: SessionId): Promise<void> {
  await until(async () => (await stateOf(bed, id)) === "running");
  bed.port.finishTurn(id);
  await until(async () => (await bed.repo.find(id))?.warmUntil !== null);
  await exit(bed, id);
}

export function pass(bed: Bed, timers: ManualTimers, ms: number): void {
  bed.clock.advance(ms);
  timers.tick(ms);
}

export const failLaunch = (bed: Bed) => {
  bed.port.create = async () => err(domainError("unavailable", "cannot start"));
};

/** Ensures past any replacement delay and waits for the newest session to fail its launch. */
export const failOne = async (bed: Bed, s: ShapingSessions): Promise<void> => {
  bed.clock.advance(90_000);
  await s.ensure(SHAPING);
  const all = await rows(bed);
  const last = all.at(-1);
  if (last === undefined) throw new Error("no session");
  await until(async () => (await stateOf(bed, last.id)) === "failed");
};
