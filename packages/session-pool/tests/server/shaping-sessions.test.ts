import { afterEach, describe, expect, test } from "bun:test";
import { domainError, err } from "@livespec/contracts";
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
  SHAPING_FAILURE_CAP,
  shapingContextKey,
  shapingSourceKey,
  type ShapingSessionsDeps,
} from "../../src/server/shaping-sessions.ts";
import {
  addSource,
  BED,
  contextKeysOf,
  contextRead,
  exit,
  failLaunch,
  failOne,
  inputsOf,
  keysOf,
  rows,
  setup,
  sourceAt,
  sourceTextsOf,
} from "./shaping-support.ts";

let bed: Bed;
afterEach(async () => {
  await bed.pool.dispose();
  await bed.dispose();
});

describe("createShapingSessions", () => {
  test("Ensure reports what it did", async () => {
    bed = await createBed(BED);
    const { sessions, answers } = setup(bed);
    expect(await sessions.ensure(SHAPING)).toBe("opened");
    expect(await sessions.ensure(SHAPING)).toBe("live");
    // A declined Shaping has no session and the source answers nothing for it.
    await sessions.close(SHAPING);
    answers.none = true;
    // Past the replacement delay, so the answer is the source's.
    bed.clock.advance(90_000);
    expect(await sessions.ensure(SHAPING)).toBe("none");
  });

  test("ensure reports a live session although the source answers nothing", async () => {
    bed = await createBed(BED);
    const { sessions, answers } = setup(bed);
    await sessions.ensure(SHAPING);
    answers.none = true;
    expect(await sessions.ensure(SHAPING)).toBe("live");
    expect(await rows(bed)).toHaveLength(1);
  });

  test("ensure reports none while the replacement waits, then opened", async () => {
    bed = await createBed(BED);
    const { sessions } = setup(bed);
    await sessions.ensure(SHAPING);
    await sessions.close(SHAPING);
    expect(await sessions.ensure(SHAPING)).toBe("none");
    expect(await rows(bed)).toHaveLength(1);
    bed.clock.advance(90_000);
    expect(await sessions.ensure(SHAPING)).toBe("opened");
    expect(await rows(bed)).toHaveLength(2);
  });

  test("ensure reports none when the pool refuses to open", async () => {
    bed = await createBed(BED);
    const { sessions } = setup(bed, {
      pool: {
        open: async () => err(domainError("store-failed", "scripted")),
        replace: bed.pool.replace,
        enqueue: bed.pool.enqueue,
        close: bed.pool.close,
      },
    });
    expect(await sessions.ensure(SHAPING)).toBe("none");
  });

  test("ensuring twice opens one session", async () => {
    bed = await createBed(BED);
    const { sessions } = setup(bed);
    await Promise.all([sessions.ensure(SHAPING), sessions.ensure(SHAPING)]);
    const all = await rows(bed);
    expect(all).toHaveLength(1);
    expect(all[0]?.generation).toBe(1);
    const inputs = await inputsOf(bed, all[0]!.id);
    expect(inputs.map((i) => i.idempotencyKey)).toEqual([
      shapingContextKey(SHAPING, all[0]!.id, 0),
    ]);
  });

  test("a source without an answer opens nothing", async () => {
    bed = await createBed(BED);
    const { sessions, answers } = setup(bed);
    answers.none = true;
    await sessions.ensure(SHAPING);
    expect(await rows(bed)).toHaveLength(0);
  });

  test("a failed session is replaced", async () => {
    bed = await createBed(BED);
    const { sessions } = setup(bed);
    await sessions.ensure(SHAPING);
    const first = (await rows(bed))[0]!;
    await until(async () => (await stateOf(bed, first.id)) === "running");
    bed.port.finishTurn(first.id);
    await until(async () => (await bed.repo.find(first.id))?.warmUntil !== null);
    await enqueueOk(bed, first.id, "notice", "unread");
    bed.port.emit(first.id, { kind: "exited", code: 1 });
    await until(async () => (await stateOf(bed, first.id)) === "failed");
    bed.clock.advance(90_000);
    await sessions.ensure(SHAPING);
    const all = await rows(bed);
    expect(all).toHaveLength(2);
    const second = all[1]!;
    expect(second.generation).toBe(2);
    expect(second.brief).toEqual(first.brief);
    expect(await stateOf(bed, first.id)).toBe("failed");
    const inputs = await inputsOf(bed, second.id);
    expect(inputs.filter((i) => i.text === "ctx")).toHaveLength(1);
    expect(inputs.some((i) => i.idempotencyKey.startsWith("unread"))).toBe(true);
    expect(inputs.find((i) => i.text === "ctx")?.idempotencyKey).toBe(
      shapingContextKey(SHAPING, second.id, 0),
    );
  });

  test("an unread context moves with the replacement", async () => {
    bed = await createBed(BED);
    const original = bed.port.create;
    failLaunch(bed);
    const { sessions } = setup(bed);
    await failOne(bed, sessions);
    const first = (await rows(bed))[0]!;
    bed.port.create = original;
    bed.clock.advance(90_000);
    await sessions.ensure(SHAPING);
    const second = (await rows(bed))[1]!;
    const contexts = (await inputsOf(bed, second.id)).filter((i) =>
      i.idempotencyKey.startsWith(`shaping:${SHAPING}:context:`),
    );
    expect(contexts.map((i) => i.idempotencyKey)).toEqual([
      shapingContextKey(SHAPING, first.id, 0),
    ]);
  });

  test("three failures in a row stop the replacements, a retry passes once", async () => {
    bed = await createBed(BED);
    failLaunch(bed);
    const { sessions } = setup(bed);
    for (let i = 0; i < SHAPING_FAILURE_CAP; i++) await failOne(bed, sessions);
    expect(await sessions.ensure(SHAPING)).toBe("none");
    expect(await rows(bed)).toHaveLength(3);
    const errors = bed.logger.logs.filter((l) => l.level === "error");
    expect(errors).toHaveLength(1);
    expect(errors[0]?.fields).toMatchObject({ shapingId: SHAPING, count: 3 });
    expect(await sessions.ensure(SHAPING, { retry: true })).toBe("opened");
    const all = await rows(bed);
    expect(all).toHaveLength(4);
    expect(all[3]?.generation).toBe(4);
  });

  test("a worked session resets the count", async () => {
    bed = await createBed(BED);
    const original = bed.port.create;
    const { sessions } = setup(bed);
    await sessions.ensure(SHAPING);
    const first = (await rows(bed))[0]!;
    await until(async () => (await stateOf(bed, first.id)) === "running");
    bed.port.finishTurn(first.id);
    await until(async () => (await bed.repo.find(first.id))?.warmUntil !== null);
    bed.port.emit(first.id, { kind: "exited", code: 1 });
    await until(async () => (await stateOf(bed, first.id)) === "failed");
    failLaunch(bed);
    await failOne(bed, sessions);
    await failOne(bed, sessions);
    bed.port.create = original;
    bed.clock.advance(90_000);
    await sessions.ensure(SHAPING);
    const all = await rows(bed);
    expect(all).toHaveLength(4);
    expect(all[3]?.generation).toBe(4);
  });

  test("concurrent ensure and existing pending session open none", async () => {
    bed = await createBed(BED);
    const opened = await bed.pool.open(shapingRequest());
    if (!opened.ok) throw new Error("open failed");
    const { sessions } = setup(bed);
    await Promise.all([sessions.ensure(SHAPING), sessions.ensure(SHAPING)]);
    expect(await rows(bed)).toHaveLength(1);
    const contexts = (await inputsOf(bed, opened.value)).filter((i) => i.text === "ctx");
    expect(contexts).toHaveLength(1);
  });

  test("Ensuring does not wait for the agent", async () => {
    bed = await createBed(BED);
    const { sessions, answers } = setup(bed);
    await sessions.ensure(SHAPING);
    const id = (await rows(bed))[0]!.id;
    await contextRead(bed, id);
    await until(async () => (await stateOf(bed, id)) === "running");
    bed.port.holdDeliveries();
    const asked = Promise.withResolvers<void>();
    const deliver = bed.port.deliver.bind(bed.port);
    bed.port.deliver = (s, input) => {
      asked.resolve();
      return deliver(s, input);
    };
    addSource(answers);
    expect(await sessions.ensure(SHAPING)).toBe("live");
    await asked.promise;
    const before = bed.timers.pending();
    const closing = sessions.close(SHAPING);
    await until(() => bed.timers.pending() > before);
    bed.timers.tick(10_000);
    await closing;
    expect(await stateOf(bed, id)).toBe("closed");
  });

  test("closing stops the Shaping session and its scouts", async () => {
    bed = await createBed(BED);
    const { sessions } = setup(bed);
    await sessions.ensure(SHAPING);
    const main = (await rows(bed))[0]!;
    await until(async () => (await stateOf(bed, main.id)) === "running");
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
    const { sessions: opener } = setup(bed);
    await opener.ensure(SHAPING);
    const main = (await rows(bed))[0]!;
    await until(async () => (await stateOf(bed, main.id)) === "running");
    const scout = await openIdle(
      bed,
      scoutRequest({ subject: { kind: "shaping", id: SHAPING }, taskId: "t1" }),
    );
    const { sessions } = setup(bed, {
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
    const { sessions: opener } = setup(bed);
    await opener.ensure(SHAPING);
    const main = (await rows(bed))[0]!;
    const { sessions } = setup(bed, {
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
    const { sessions, reads } = setup(bed, {}, gate);
    const ensured = sessions.ensure(SHAPING);
    await until(() => reads.length === 1);
    const closed = sessions.close(SHAPING);
    release();
    await Promise.all([ensured, closed]);
    const all = await rows(bed);
    expect(all).toHaveLength(1);
    await until(async () => (await stateOf(bed, all[0]!.id)) === "closed");
  });
});

describe("later sources of a Shaping session", () => {
  test("added source reaches the live session once", async () => {
    bed = await createBed(BED);
    const { sessions, answers } = setup(bed);
    addSource(answers);
    addSource(answers);
    await sessions.ensure(SHAPING);
    const id = (await rows(bed))[0]!.id;
    addSource(answers, { seq: 3, class: "instruction", text: "drop the CLI part" });
    await sessions.ensure(SHAPING);
    await sessions.ensure(SHAPING);
    expect(await keysOf(bed, id)).toEqual([
      shapingContextKey(SHAPING, id, 2),
      shapingSourceKey(SHAPING, 3),
    ]);
    expect((await inputsOf(bed, id))[1]).toMatchObject({
      class: "instruction",
      text: "drop the CLI part",
    });
  });

  test("sources in the first context are not repeated", async () => {
    bed = await createBed(BED);
    const { sessions, answers } = setup(bed);
    addSource(answers);
    addSource(answers);
    await sessions.ensure(SHAPING);
    const id = (await rows(bed))[0]!.id;
    expect(await keysOf(bed, id)).toEqual([shapingContextKey(SHAPING, id, 2)]);
  });

  test("several later sources go in sequence order with their class", async () => {
    bed = await createBed(BED);
    const { sessions, answers } = setup(bed);
    addSource(answers);
    await sessions.ensure(SHAPING);
    const id = (await rows(bed))[0]!.id;
    answers.sources.push(
      sourceAt(10),
      { seq: 2, class: "instruction", text: "reply" },
      sourceAt(9),
    );
    await sessions.ensure(SHAPING);
    expect((await inputsOf(bed, id)).slice(1).map((i) => [i.text, i.class])).toEqual([
      ["reply", "instruction"],
      ["source 9", "signal"],
      ["source 10", "signal"],
    ]);
  });

  test("a read context is not sent again", async () => {
    bed = await createBed(BED);
    const { sessions, answers } = setup(bed);
    addSource(answers);
    await sessions.ensure(SHAPING);
    const id = (await rows(bed))[0]!.id;
    await contextRead(bed, id);
    addSource(answers);
    await sessions.ensure(SHAPING);
    expect(await contextKeysOf(bed, id)).toEqual([shapingContextKey(SHAPING, id, 1)]);
    expect(await sourceTextsOf(bed, id)).toEqual(["source 2"]);
  });

  test("a source added while the session is pending is sent once", async () => {
    // Without the MCP origin nothing launches, so the session stays pending.
    bed = await createBed({ ...BED, originSet: false });
    const { sessions, answers } = setup(bed);
    addSource(answers);
    await sessions.ensure(SHAPING);
    const id = (await rows(bed))[0]!.id;
    addSource(answers);
    await Promise.all([sessions.ensure(SHAPING), sessions.ensure(SHAPING)]);
    expect(await stateOf(bed, id)).toBe("pending");
    bed.origin.set(ORIGIN);
    await until(() => bed.port.delivered(id).length === 2);
    await sessions.ensure(SHAPING);
    expect(bed.port.delivered(id).map((d) => d.text)).toEqual(["ctx", "source 2"]);
    expect(await keysOf(bed, id)).toEqual([
      shapingContextKey(SHAPING, id, 1),
      shapingSourceKey(SHAPING, 2),
    ]);
  });

  test("a source stored after the covered number was read is sent with the first context", async () => {
    bed = await createBed(BED);
    const { sessions, answers } = setup(bed);
    addSource(answers);
    answers.sources.push(sourceAt(2));
    await sessions.ensure(SHAPING);
    const id = (await rows(bed))[0]!.id;
    expect(await keysOf(bed, id)).toEqual([
      shapingContextKey(SHAPING, id, 1),
      shapingSourceKey(SHAPING, 2),
    ]);
  });

  test("unread source moves with the replacement", async () => {
    bed = await createBed({ ...BED, originSet: false });
    const original = bed.port.create;
    failLaunch(bed);
    const { sessions, answers } = setup(bed);
    addSource(answers);
    await sessions.ensure(SHAPING);
    addSource(answers);
    await sessions.ensure(SHAPING);
    const first = (await rows(bed))[0]!.id;
    bed.origin.set(ORIGIN);
    await until(async () => (await stateOf(bed, first)) === "failed");
    bed.port.create = original;
    bed.clock.advance(90_000);
    await sessions.ensure(SHAPING);
    await sessions.ensure(SHAPING);
    const second = (await rows(bed))[1]!.id;
    expect(await contextKeysOf(bed, second)).toEqual([shapingContextKey(SHAPING, first, 1)]);
    expect(await sourceTextsOf(bed, second)).toEqual(["source 2"]);
  });

  test("a source added after the context moved is sent to the successor", async () => {
    bed = await createBed(BED);
    const original = bed.port.create;
    failLaunch(bed);
    const { sessions, answers } = setup(bed);
    addSource(answers);
    await failOne(bed, sessions);
    const first = (await rows(bed))[0]!.id;
    bed.port.create = original;
    addSource(answers);
    bed.clock.advance(90_000);
    await sessions.ensure(SHAPING);
    const second = (await rows(bed))[1]!.id;
    expect(await contextKeysOf(bed, second)).toEqual([shapingContextKey(SHAPING, first, 1)]);
    expect(await sourceTextsOf(bed, second)).toEqual(["source 2"]);
  });

  test("replacement after a read context", async () => {
    bed = await createBed(BED);
    const { sessions, answers } = setup(bed);
    addSource(answers);
    await sessions.ensure(SHAPING);
    const first = (await rows(bed))[0]!.id;
    await contextRead(bed, first);
    addSource(answers);
    await sessions.ensure(SHAPING);
    await until(() => bed.port.delivered(first).length === 2);
    bed.port.finishTurn(first);
    await until(async () => (await inputsOf(bed, first)).every((i) => i.state === "read"));
    await exit(bed, first);
    bed.clock.advance(90_000);
    await sessions.ensure(SHAPING);
    const second = (await rows(bed))[1]!.id;
    expect(await contextKeysOf(bed, second)).toEqual([shapingContextKey(SHAPING, second, 2)]);
    expect(await sourceTextsOf(bed, second)).toEqual([]);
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
    const { sessions, answers } = setup(bed);
    addSource(answers);
    addSource(answers);
    await sessions.ensure(SHAPING);
    await sessions.ensure(SHAPING);
    expect(await contextKeysOf(bed, id)).toEqual([old]);
    expect(await sourceTextsOf(bed, id)).toEqual(["source 1", "source 2"]);
  });
});

describe("failed source delivery", () => {
  /** The bed's pool with an enqueue that refuses the Inputs whose text `refused` holds. */
  const refusing = (refused: Set<string>): ShapingSessionsDeps["pool"] => ({
    open: bed.pool.open,
    replace: bed.pool.replace,
    close: bed.pool.close,
    enqueue: async (s, input, trigger, options) =>
      refused.has(input.text)
        ? err(domainError("invalid-input", `refused ${input.text}`))
        : bed.pool.enqueue(s, input, trigger, options),
  });

  test("failed context holds the sources back", async () => {
    bed = await createBed(BED);
    const refused = new Set(["ctx"]);
    const { sessions, answers } = setup(bed, { pool: refusing(refused) });
    addSource(answers);
    answers.sources.push(sourceAt(2));
    await sessions.ensure(SHAPING);
    const id = (await rows(bed))[0]!.id;
    expect(await keysOf(bed, id)).toEqual([]);
    refused.clear();
    await sessions.ensure(SHAPING);
    expect(await keysOf(bed, id)).toEqual([
      shapingContextKey(SHAPING, id, 1),
      shapingSourceKey(SHAPING, 2),
    ]);
  });

  test("a source that cannot be enqueued is logged by ids and code", async () => {
    bed = await createBed(BED);
    const refused = new Set(["source 2"]);
    const { sessions, answers } = setup(bed, { pool: refusing(refused) });
    addSource(answers);
    await sessions.ensure(SHAPING);
    const id = (await rows(bed))[0]!.id;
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
    expect(await sourceTextsOf(bed, id)).toEqual(["source 3"]);
    refused.clear();
    await sessions.ensure(SHAPING);
    expect(await sourceTextsOf(bed, id)).toEqual(["source 3", "source 2"]);
  });
});
