import { afterEach, describe, expect, test } from "bun:test";
import { domainError, err, type SessionId, type ShapingId } from "@livespec/contracts";
import { createBed, ORIGIN, type Bed } from "../testing/index.ts";
import {
  enqueueOk,
  openIdle,
  scoutRequest,
  SHAPING,
  shapingRequest,
  stateOf,
  until,
} from "../testing/support.ts";
import type { OpenSessionRequest } from "../../src/server/deps.ts";
import {
  createShapingSessions,
  SHAPING_FAILURE_CAP,
  shapingContextKey,
  shapingSourceKey,
  type ShapingSessions,
  type ShapingSessionsDeps,
} from "../../src/server/shaping-sessions.ts";

// Shaping sessions launch on deep models, scouts on basic ones.
const BED = {
  models: [
    { id: "model-a", tier: "deep" as const },
    { id: "model-b", tier: "basic" as const },
  ],
};

let bed: Bed;
afterEach(async () => {
  await bed.pool.dispose();
  await bed.dispose();
});

type Read = { id: ShapingId; generation: number };

type Answer = NonNullable<Awaited<ReturnType<ShapingSessionsDeps["source"]["read"]>>>;

/** What the test source answers; tests change it between ensures. */
type Answers = { none: boolean; covers: number; sources: Answer["sources"][number][] };

const sourceAt = (seq: number): Answers["sources"][number] => ({
  seq,
  class: "signal",
  text: `source ${seq}`,
});

/** A source stored after the last read: the next context would hold it too. */
function addSource(answers: Answers, source = sourceAt(answers.sources.length + 1)): void {
  answers.sources.push(source);
  answers.covers = source.seq;
}

function setup(over: Partial<ShapingSessionsDeps> = {}, gate?: Promise<void>) {
  const reads: Read[] = [];
  const answers: Answers = { none: false, covers: 0, sources: [] };
  const sessions: ShapingSessions = createShapingSessions({
    pool: bed.pool,
    repo: bed.repo,
    queue: bed.queue,
    logger: bed.logger,
    source: {
      async read(id, generation) {
        reads.push({ id, generation });
        if (gate !== undefined) await gate;
        if (answers.none) return undefined;
        const { covers, sources } = answers;
        return {
          request: shapingRequest({ generation }),
          context: "ctx",
          covers,
          sources: [...sources],
        };
      },
    },
    ...over,
  });
  return { sessions, reads, answers };
}

const rows = async () =>
  (await bed.repo.listBySubject({ kind: "shaping", id: SHAPING })).filter(
    (r) => r.role === "shaping",
  );

const inputsOf = (id: SessionId) =>
  bed.queue.list({ sessionId: id }, { states: ["queued", "delivered", "read", "acknowledged"] });

const keysOf = async (id: SessionId) => (await inputsOf(id)).map((i) => i.idempotencyKey);

const sourceTextsOf = async (id: SessionId) =>
  (await inputsOf(id))
    .filter((i) => i.idempotencyKey.startsWith(`shaping:${SHAPING}:source:`))
    .map((i) => i.text);

const contextKeysOf = async (id: SessionId) =>
  (await keysOf(id)).filter((k) => k.startsWith(`shaping:${SHAPING}:context:`));

/** Waits until the session has read its context, which starts its first turn. */
const contextRead = (id: SessionId) =>
  until(async () => (await inputsOf(id)).some((i) => i.text === "ctx" && i.state === "read"));

const exit = async (id: SessionId) => {
  bed.port.emit(id, { kind: "exited", code: 1 });
  await until(async () => (await stateOf(bed, id)) === "failed");
};

const failLaunch = () => {
  bed.port.create = async () => err(domainError("unavailable", "cannot start"));
};

const failOne = async (s: ShapingSessions): Promise<void> => {
  await s.ensure(SHAPING);
  const all = await rows();
  const last = all.at(-1);
  if (last === undefined) throw new Error("no session");
  await until(async () => (await stateOf(bed, last.id)) === "failed");
};

describe("createShapingSessions", () => {
  test("ensuring twice opens one session", async () => {
    bed = await createBed(BED);
    const { sessions } = setup();
    await Promise.all([sessions.ensure(SHAPING), sessions.ensure(SHAPING)]);
    const all = await rows();
    expect(all).toHaveLength(1);
    expect(all[0]?.generation).toBe(1);
    const inputs = await inputsOf(all[0]!.id);
    expect(inputs.map((i) => i.idempotencyKey)).toEqual([
      shapingContextKey(SHAPING, all[0]!.id, 0),
    ]);
  });

  test("a source without an answer opens nothing", async () => {
    bed = await createBed(BED);
    const { sessions, answers } = setup();
    answers.none = true;
    await sessions.ensure(SHAPING);
    expect(await rows()).toHaveLength(0);
  });

  test("a failed session is replaced", async () => {
    bed = await createBed(BED);
    const { sessions } = setup();
    await sessions.ensure(SHAPING);
    const first = (await rows())[0]!;
    await until(async () => (await stateOf(bed, first.id)) === "idle");
    await until(async () => (await stateOf(bed, first.id)) === "running");
    bed.port.finishTurn(first.id);
    await until(async () => (await bed.repo.find(first.id))?.warmUntil !== null);
    await enqueueOk(bed, first.id, "notice", "unread");
    bed.port.emit(first.id, { kind: "exited", code: 1 });
    await until(async () => (await stateOf(bed, first.id)) === "failed");
    await sessions.ensure(SHAPING);
    const all = await rows();
    expect(all).toHaveLength(2);
    const second = all[1]!;
    expect(second.generation).toBe(2);
    expect(second.brief).toEqual(first.brief);
    expect(await stateOf(bed, first.id)).toBe("failed");
    const inputs = await inputsOf(second.id);
    expect(inputs.filter((i) => i.text === "ctx")).toHaveLength(1);
    expect(inputs.some((i) => i.idempotencyKey.startsWith("unread"))).toBe(true);
    expect(inputs.find((i) => i.text === "ctx")?.idempotencyKey).toBe(
      shapingContextKey(SHAPING, second.id, 0),
    );
  });

  test("an unread context moves with the replacement", async () => {
    bed = await createBed(BED);
    const original = bed.port.create;
    failLaunch();
    const { sessions } = setup();
    await failOne(sessions);
    const first = (await rows())[0]!;
    bed.port.create = original;
    await sessions.ensure(SHAPING);
    const second = (await rows())[1]!;
    const contexts = (await inputsOf(second.id)).filter((i) =>
      i.idempotencyKey.startsWith(`shaping:${SHAPING}:context:`),
    );
    expect(contexts.map((i) => i.idempotencyKey)).toEqual([
      shapingContextKey(SHAPING, first.id, 0),
    ]);
  });

  test("three failures in a row stop the replacements, a retry passes once", async () => {
    bed = await createBed(BED);
    failLaunch();
    const { sessions } = setup();
    for (let i = 0; i < SHAPING_FAILURE_CAP; i++) await failOne(sessions);
    await sessions.ensure(SHAPING);
    expect(await rows()).toHaveLength(3);
    const errors = bed.logger.logs.filter((l) => l.level === "error");
    expect(errors).toHaveLength(1);
    expect(errors[0]?.fields).toMatchObject({ shapingId: SHAPING, count: 3 });
    await sessions.ensure(SHAPING, { retry: true });
    const all = await rows();
    expect(all).toHaveLength(4);
    expect(all[3]?.generation).toBe(4);
  });

  test("a worked session resets the count", async () => {
    bed = await createBed(BED);
    const original = bed.port.create;
    const { sessions } = setup();
    await sessions.ensure(SHAPING);
    const first = (await rows())[0]!;
    await until(async () => (await stateOf(bed, first.id)) === "idle");
    await until(async () => (await stateOf(bed, first.id)) === "running");
    bed.port.finishTurn(first.id);
    await until(async () => (await bed.repo.find(first.id))?.warmUntil !== null);
    bed.port.emit(first.id, { kind: "exited", code: 1 });
    await until(async () => (await stateOf(bed, first.id)) === "failed");
    failLaunch();
    await failOne(sessions);
    await failOne(sessions);
    bed.port.create = original;
    await sessions.ensure(SHAPING);
    const all = await rows();
    expect(all).toHaveLength(4);
    expect(all[3]?.generation).toBe(4);
  });

  test("concurrent ensure and existing pending session open none", async () => {
    bed = await createBed(BED);
    const opened = await bed.pool.open(shapingRequest());
    if (!opened.ok) throw new Error("open failed");
    const { sessions } = setup();
    await Promise.all([sessions.ensure(SHAPING), sessions.ensure(SHAPING)]);
    expect(await rows()).toHaveLength(1);
    const contexts = (await inputsOf(opened.value)).filter((i) => i.text === "ctx");
    expect(contexts).toHaveLength(1);
  });

  test("closing stops the Shaping session and its scouts", async () => {
    bed = await createBed(BED);
    const { sessions } = setup();
    await sessions.ensure(SHAPING);
    const main = (await rows())[0]!;
    await until(async () => (await stateOf(bed, main.id)) === "idle");
    const scoutAt = (taskId: string): OpenSessionRequest =>
      scoutRequest({ subject: { kind: "shaping", id: SHAPING }, taskId });
    const scout = await openIdle(bed, scoutAt("t1"));
    const done = await openIdle(bed, scoutAt("t2"));
    await bed.pool.close(done);
    await sessions.close(SHAPING);
    expect(await stateOf(bed, main.id)).toBe("closed");
    expect(await stateOf(bed, scout)).toBe("closed");
    expect(await stateOf(bed, done)).toBe("closed");
  });

  test("a failed stop does not stop the others", async () => {
    bed = await createBed(BED);
    const { sessions: opener } = setup();
    await opener.ensure(SHAPING);
    const main = (await rows())[0]!;
    await until(async () => (await stateOf(bed, main.id)) === "idle");
    const scout = await openIdle(
      bed,
      scoutRequest({ subject: { kind: "shaping", id: SHAPING }, taskId: "t1" }),
    );
    const { sessions } = setup({
      pool: {
        open: bed.pool.open,
        replace: bed.pool.replace,
        enqueue: bed.pool.enqueue,
        close: async (s) => {
          if (s === main.id) throw new Error("boom");
          return bed.pool.close(s);
        },
      },
    });
    await sessions.close(SHAPING);
    expect(await stateOf(bed, scout)).toBe("closed");
    const warns = bed.logger.logs.filter((l) => l.msg === "shaping session not closed");
    expect(warns).toHaveLength(1);
    expect(warns[0]?.level).toBe("warn");
    expect(warns[0]?.fields).toMatchObject({ sessionId: main.id });
  });

  test("a close answering session-not-found is logged", async () => {
    bed = await createBed(BED);
    const { sessions: opener } = setup();
    await opener.ensure(SHAPING);
    const main = (await rows())[0]!;
    const { sessions } = setup({
      pool: {
        open: bed.pool.open,
        replace: bed.pool.replace,
        enqueue: bed.pool.enqueue,
        close: async () => err(domainError("session-not-found", "gone")),
      },
    });
    await sessions.close(SHAPING);
    const warns = bed.logger.logs.filter((l) => l.msg === "shaping session not closed");
    expect(warns).toHaveLength(1);
    expect(warns[0]?.fields).toMatchObject({ sessionId: main.id, error: "session-not-found" });
  });

  test("close after an in-flight ensure stops what it opened", async () => {
    bed = await createBed(BED);
    let release: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => (release = resolve));
    const { sessions, reads } = setup({}, gate);
    const ensured = sessions.ensure(SHAPING);
    await until(() => reads.length === 1);
    const closed = sessions.close(SHAPING);
    release();
    await Promise.all([ensured, closed]);
    const all = await rows();
    expect(all).toHaveLength(1);
    await until(async () => (await stateOf(bed, all[0]!.id)) === "closed");
  });
});

describe("later sources of a Shaping session", () => {
  test("added source reaches the live session once", async () => {
    bed = await createBed(BED);
    const { sessions, answers } = setup();
    addSource(answers);
    addSource(answers);
    await sessions.ensure(SHAPING);
    const id = (await rows())[0]!.id;
    addSource(answers, { seq: 3, class: "instruction", text: "drop the CLI part" });
    await sessions.ensure(SHAPING);
    await sessions.ensure(SHAPING);
    expect(await keysOf(id)).toEqual([
      shapingContextKey(SHAPING, id, 2),
      shapingSourceKey(SHAPING, 3),
    ]);
    expect((await inputsOf(id))[1]).toMatchObject({
      class: "instruction",
      text: "drop the CLI part",
    });
  });

  test("sources in the first context are not repeated", async () => {
    bed = await createBed(BED);
    const { sessions, answers } = setup();
    addSource(answers);
    addSource(answers);
    await sessions.ensure(SHAPING);
    const id = (await rows())[0]!.id;
    expect(await keysOf(id)).toEqual([shapingContextKey(SHAPING, id, 2)]);
  });

  test("several later sources go in sequence order with their class", async () => {
    bed = await createBed(BED);
    const { sessions, answers } = setup();
    addSource(answers);
    await sessions.ensure(SHAPING);
    const id = (await rows())[0]!.id;
    answers.sources.push(
      sourceAt(10),
      { seq: 2, class: "instruction", text: "reply" },
      sourceAt(9),
    );
    await sessions.ensure(SHAPING);
    expect((await inputsOf(id)).slice(1).map((i) => [i.text, i.class])).toEqual([
      ["reply", "instruction"],
      ["source 9", "signal"],
      ["source 10", "signal"],
    ]);
  });

  test("a read context is not sent again", async () => {
    bed = await createBed(BED);
    const { sessions, answers } = setup();
    addSource(answers);
    await sessions.ensure(SHAPING);
    const id = (await rows())[0]!.id;
    await contextRead(id);
    addSource(answers);
    await sessions.ensure(SHAPING);
    expect(await contextKeysOf(id)).toEqual([shapingContextKey(SHAPING, id, 1)]);
    expect(await sourceTextsOf(id)).toEqual(["source 2"]);
  });

  test("a source added while the session is pending is sent once", async () => {
    // Without the MCP origin nothing launches, so the session stays pending.
    bed = await createBed({ ...BED, originSet: false });
    const { sessions, answers } = setup();
    addSource(answers);
    await sessions.ensure(SHAPING);
    const id = (await rows())[0]!.id;
    addSource(answers);
    await Promise.all([sessions.ensure(SHAPING), sessions.ensure(SHAPING)]);
    expect(await stateOf(bed, id)).toBe("pending");
    bed.origin.set(ORIGIN);
    await until(() => bed.port.delivered(id).length === 2);
    await sessions.ensure(SHAPING);
    expect(bed.port.delivered(id).map((d) => d.text)).toEqual(["ctx", "source 2"]);
    expect(await keysOf(id)).toEqual([
      shapingContextKey(SHAPING, id, 1),
      shapingSourceKey(SHAPING, 2),
    ]);
  });

  test("a source stored after the covered number was read is sent with the first context", async () => {
    bed = await createBed(BED);
    const { sessions, answers } = setup();
    addSource(answers);
    answers.sources.push(sourceAt(2));
    await sessions.ensure(SHAPING);
    const id = (await rows())[0]!.id;
    expect(await keysOf(id)).toEqual([
      shapingContextKey(SHAPING, id, 1),
      shapingSourceKey(SHAPING, 2),
    ]);
  });

  test("unread source moves with the replacement", async () => {
    bed = await createBed({ ...BED, originSet: false });
    const original = bed.port.create;
    failLaunch();
    const { sessions, answers } = setup();
    addSource(answers);
    await sessions.ensure(SHAPING);
    addSource(answers);
    await sessions.ensure(SHAPING);
    const first = (await rows())[0]!.id;
    bed.origin.set(ORIGIN);
    await until(async () => (await stateOf(bed, first)) === "failed");
    bed.port.create = original;
    await sessions.ensure(SHAPING);
    await sessions.ensure(SHAPING);
    const second = (await rows())[1]!.id;
    expect(await contextKeysOf(second)).toEqual([shapingContextKey(SHAPING, first, 1)]);
    expect(await sourceTextsOf(second)).toEqual(["source 2"]);
  });

  test("a source added after the context moved is sent to the successor", async () => {
    bed = await createBed(BED);
    const original = bed.port.create;
    failLaunch();
    const { sessions, answers } = setup();
    addSource(answers);
    await failOne(sessions);
    const first = (await rows())[0]!.id;
    bed.port.create = original;
    addSource(answers);
    await sessions.ensure(SHAPING);
    const second = (await rows())[1]!.id;
    expect(await contextKeysOf(second)).toEqual([shapingContextKey(SHAPING, first, 1)]);
    expect(await sourceTextsOf(second)).toEqual(["source 2"]);
  });

  test("replacement after a read context", async () => {
    bed = await createBed(BED);
    const { sessions, answers } = setup();
    addSource(answers);
    await sessions.ensure(SHAPING);
    const first = (await rows())[0]!.id;
    await contextRead(first);
    addSource(answers);
    await sessions.ensure(SHAPING);
    await until(() => bed.port.delivered(first).length === 2);
    bed.port.finishTurn(first);
    await until(async () => (await inputsOf(first)).every((i) => i.state === "read"));
    await exit(first);
    await sessions.ensure(SHAPING);
    const second = (await rows())[1]!.id;
    expect(await contextKeysOf(second)).toEqual([shapingContextKey(SHAPING, second, 2)]);
    expect(await sourceTextsOf(second)).toEqual([]);
  });

  test("context written before sources were numbered", async () => {
    bed = await createBed(BED);
    const opened = await bed.pool.open(shapingRequest());
    if (!opened.ok) throw new Error("open failed");
    const id = opened.value;
    const old = `shaping:${SHAPING}:context:${id}`;
    const queued = await bed.pool.enqueue(id, {
      projectId: shapingRequest().projectId,
      class: "instruction",
      text: "ctx",
      idempotencyKey: old,
    });
    if (!queued.ok) throw new Error("enqueue failed");
    const { sessions, answers } = setup();
    addSource(answers);
    addSource(answers);
    await sessions.ensure(SHAPING);
    await sessions.ensure(SHAPING);
    expect(await contextKeysOf(id)).toEqual([old]);
    expect(await sourceTextsOf(id)).toEqual(["source 1", "source 2"]);
  });
});

describe("failed source delivery", () => {
  /** The bed's pool with an enqueue that refuses the Inputs whose text `refused` holds. */
  const refusing = (refused: Set<string>): ShapingSessionsDeps["pool"] => ({
    open: bed.pool.open,
    replace: bed.pool.replace,
    close: bed.pool.close,
    enqueue: async (s, input, trigger) =>
      refused.has(input.text)
        ? err(domainError("invalid-input", `refused ${input.text}`))
        : bed.pool.enqueue(s, input, trigger),
  });

  test("failed context holds the sources back", async () => {
    bed = await createBed(BED);
    const refused = new Set(["ctx"]);
    const { sessions, answers } = setup({ pool: refusing(refused) });
    addSource(answers);
    answers.sources.push(sourceAt(2));
    await sessions.ensure(SHAPING);
    const id = (await rows())[0]!.id;
    expect(await keysOf(id)).toEqual([]);
    refused.clear();
    await sessions.ensure(SHAPING);
    expect(await keysOf(id)).toEqual([
      shapingContextKey(SHAPING, id, 1),
      shapingSourceKey(SHAPING, 2),
    ]);
  });

  test("a source that cannot be enqueued is logged by ids and code", async () => {
    bed = await createBed(BED);
    const refused = new Set(["source 2"]);
    const { sessions, answers } = setup({ pool: refusing(refused) });
    addSource(answers);
    await sessions.ensure(SHAPING);
    const id = (await rows())[0]!.id;
    addSource(answers);
    addSource(answers);
    await sessions.ensure(SHAPING);
    expect(bed.logger.logs.filter((l) => l.level === "warn")).toEqual([
      {
        level: "warn",
        msg: "shaping source not enqueued",
        fields: { shapingId: SHAPING, sessionId: id, seq: 2, error: "invalid-input" },
      },
    ]);
    expect(await sourceTextsOf(id)).toEqual(["source 3"]);
    refused.clear();
    await sessions.ensure(SHAPING);
    expect(await sourceTextsOf(id)).toEqual(["source 3", "source 2"]);
  });
});
