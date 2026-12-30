import { afterEach, describe, expect, test } from "bun:test";
import { idOf, type SessionId } from "@livespec/contracts";
import type { NewSession } from "../../src/store/records.ts";
import { createBed, ORIGIN, PROJECT, type Bed, type BedOptions } from "../testing/index.ts";
import {
  enqueueOk,
  gate,
  implementerRequest,
  mainRequest,
  openIdle,
  openOk,
  replaceOk,
  restartBed,
  schedulerPass,
  scoutRequest,
  settled,
  stateOf,
  texts,
  until,
} from "../testing/support.ts";

const beds: Bed[] = [];
const gates: { open(): void }[] = [];
afterEach(async () => {
  for (const g of gates.splice(0)) g.open();
  for (const b of beds.splice(0).toReversed()) {
    await b.pool.dispose();
    await b.dispose();
  }
});

const heldGate = () => {
  const g = gate();
  gates.push(g);
  return g;
};

async function newBed(options: BedOptions = {}): Promise<Bed> {
  const bed = await createBed({ tier: "deep", ...options });
  beds.push(bed);
  return bed;
}

async function restart(first: Bed): Promise<Bed> {
  const next = await restartBed(first);
  beds.push(next);
  return next;
}

const unreadOf = async (bed: Bed, id: SessionId) =>
  (await bed.queue.list({ sessionId: id }, { states: ["queued", "delivered"] })).map((i) => i.text);

/** Stores an Input without telling the pool, as one left behind by a stop of the app. */
async function leave(bed: Bed, id: SessionId, text: string, key = text): Promise<void> {
  const publish = bed.bus.publish.bind(bed.bus);
  bed.bus.publish = async () => ({ delivered: 0, failures: [] });
  try {
    const queued = await bed.queue.enqueue({
      projectId: PROJECT,
      sessionId: id,
      class: "answer",
      text,
      idempotencyKey: key,
    });
    if (!queued.ok) throw new Error(queued.error.code);
  } finally {
    bed.bus.publish = publish;
  }
}

/** Stores a successor of `id` and nothing else, as a replacement cut short does. */
async function storeSuccessor(
  bed: Bed,
  id: SessionId,
  name: string,
  over: Partial<NewSession> = {},
): Promise<SessionId> {
  const rec = await bed.repo.find(id);
  if (rec === undefined) throw new Error(`no session ${id}`);
  const generation = rec.generation === null ? null : rec.generation + 1;
  const { session } = await bed.repo.insert({
    ...rec,
    id: idOf("session", name),
    generation,
    holdAfter: null,
    createdAt: bed.clock.now(),
    ...over,
  });
  return session.id;
}

for (const sqlite of [true, false]) {
  describe(`Inputs follow the role: ${sqlite ? "SQLite" : "in memory"}`, () => {
    test("Late Input reaches the successor", async () => {
      const bed = await newBed({ sqlite });
      const first = await openIdle(bed, mainRequest());
      const next = await replaceOk(bed, first);
      await enqueueOk(bed, first, "answer", "late");
      await until(() => texts(bed, next).includes("late"));
      await schedulerPass(bed);
      expect(texts(bed, next).filter((t) => t === "late")).toHaveLength(1);
      expect(await unreadOf(bed, first)).toEqual([]);
    });

    test("Open effort trigger moves", async () => {
      const bed = await newBed({ sqlite });
      const first = await openIdle(bed, mainRequest());
      await enqueueOk(bed, first, "instruction", "go");
      await until(async () => (await stateOf(bed, first)) === "running");
      const input = await enqueueOk(bed, first, "instruction", "chat", { kind: "chat", id: "c-1" });
      expect(await unreadOf(bed, first)).toEqual(["chat"]);
      const next = await replaceOk(bed, first);
      const moved = await bed.repo.triggerOf(input.id);
      expect(moved).toMatchObject({ sessionId: next, outcome: null });
      await until(async () => (await stateOf(bed, next)) === "running");
      bed.port.emit(next, { kind: "tool-call", name: "t", status: "completed" });
      await until(async () => (await bed.repo.triggerOf(input.id))?.outcome !== null);
      expect(await bed.repo.undecidedTriggers(next)).toEqual([]);
    });
  });
}

describe("Inputs follow the role", () => {
  test("Input during the replacement", async () => {
    const bed = await newBed();
    const first = await openIdle(bed, mainRequest());
    const held = heldGate();
    const closing = Promise.withResolvers<void>();
    const close = bed.port.close.bind(bed.port);
    bed.port.close = async (s) => {
      if (s === first) {
        closing.resolve();
        await held.opened;
      }
      return close(s);
    };
    const replacing = replaceOk(bed, first);
    await closing.promise;
    const queued = await bed.pool.enqueue(
      first,
      { projectId: PROJECT, class: "answer", text: "meanwhile", idempotencyKey: "meanwhile" },
      undefined,
      { delivery: "background" },
    );
    expect(queued.ok).toBe(true);
    held.open();
    const next = await replacing;
    await until(() => texts(bed, next).includes("meanwhile"));
    await schedulerPass(bed);
    expect(texts(bed, next).filter((t) => t === "meanwhile")).toHaveLength(1);
    expect(texts(bed, first)).toEqual([]);
  });

  test("a session that lost its role is given no further Input", async () => {
    const bed = await newBed();
    const first = await openIdle(bed, mainRequest());
    const next = await storeSuccessor(bed, first, "s-next");
    await enqueueOk(bed, first, "instruction", "for the holder");
    await until(async () => (await unreadOf(bed, next)).length === 1);
    expect(texts(bed, first)).toEqual([]);
  });

  test("an Input a running agent already holds stays until that agent is stopped", async () => {
    const bed = await newBed();
    const first = await openIdle(bed, mainRequest());
    await enqueueOk(bed, first, "instruction", "go");
    await until(async () => (await stateOf(bed, first)) === "running");
    await enqueueOk(bed, first, "instruction", "steered");
    const next = await storeSuccessor(bed, first, "s-next");
    await enqueueOk(bed, first, "instruction", "late");
    await until(async () => (await unreadOf(bed, next)).length === 1);
    expect(await unreadOf(bed, next)).toEqual(["late"]);
    expect(await unreadOf(bed, first)).toEqual(["steered"]);
  });

  test("a wake that waited for a slot goes to the holder", async () => {
    const bed = await newBed({
      models: [
        { id: "model-a", tier: "deep" },
        { id: "model-b", tier: "basic" },
      ],
      totalSessions: 1,
    });
    const first = await openIdle(bed, mainRequest());
    const blocker = await openIdle(bed, scoutRequest());
    await enqueueOk(bed, blocker, "instruction", "go");
    await until(async () => (await stateOf(bed, blocker)) === "running");
    await enqueueOk(bed, first, "signal", "waiting");
    await schedulerPass(bed);
    const next = await storeSuccessor(bed, first, "s-next");
    bed.port.finishTurn(blocker);
    await until(async () => (await unreadOf(bed, next)).length === 1);
    expect(texts(bed, first)).toEqual([]);
  });

  test("a session replaced during a delivery is given nothing after it", async () => {
    const bed = await newBed();
    const first = await openIdle(bed, mainRequest());
    await enqueueOk(bed, first, "instruction", "go");
    await until(async () => (await stateOf(bed, first)) === "running");
    await leave(bed, first, "one");
    await leave(bed, first, "two");
    const deliver = bed.port.deliver.bind(bed.port);
    bed.port.deliver = async (s, input) => {
      if (input.text === "one") await storeSuccessor(bed, first, "s-next");
      return deliver(s, input);
    };
    await enqueueOk(bed, first, "instruction", "three");
    expect(texts(bed, first)).toEqual(["go", "one"]);
  });

  test("Replacement cut by a stop of the app", async () => {
    const bed = await newBed();
    const first = await openIdle(bed, mainRequest());
    await leave(bed, first, "one");
    await leave(bed, first, "two");
    const next = await storeSuccessor(bed, first, "s-next");
    const after = await restart(bed);
    await after.pool.recover(ORIGIN);
    await until(() => texts(after, next).length === 2);
    await schedulerPass(after);
    expect(texts(after, next)).toEqual(["one", "two"]);
    expect(await unreadOf(after, first)).toEqual([]);
  });

  test("Successor replaced before it took over", async () => {
    const bed = await newBed();
    const first = await openIdle(bed, mainRequest());
    await leave(bed, first, "one");
    const second = await storeSuccessor(bed, first, "s-second");
    await bed.repo.setState(second, "starting");
    const third = await storeSuccessor(bed, second, "s-third");
    const after = await restart(bed);
    await after.pool.recover(ORIGIN);
    await until(() => texts(after, third).length > 0);
    await schedulerPass(after);
    expect(texts(after, third)).toEqual(["one"]);
    expect(texts(after, second)).toEqual([]);
  });

  test("the successor recovery stores for a subagent takes over its open triggers", async () => {
    const bed = await newBed({ tier: "basic" });
    const first = await openIdle(bed, scoutRequest());
    await bed.repo.setState(first, "starting");
    const input = await enqueueOk(bed, first, "notice", "chat", { kind: "chat", id: "c-1" });
    const after = await restart(bed);
    await after.pool.recover(ORIGIN);
    const views = await after.repo.listBySubject(scoutRequest().subject);
    const next = views.find((s) => s.id !== first);
    expect((await after.repo.triggerOf(input.id))?.sessionId).toBe(next!.id);
  });

  test("a holder replaced during the gather passes the Inputs on", async () => {
    const bed = await newBed({ originSet: false });
    const first = await openOk(bed, mainRequest());
    await storeSuccessor(bed, first, "s-second");
    const transfer = bed.delivery.transfer.bind(bed.delivery);
    let third: SessionId | undefined;
    bed.delivery.transfer = async (from, to, opts) => {
      third ??= await storeSuccessor(bed, idOf("session", "s-second"), "s-third");
      return transfer(from, to, opts);
    };
    await enqueueOk(bed, first, "answer", "late");
    await until(async () => (await unreadOf(bed, idOf("session", "s-third"))).length === 1);
    expect(third).toBe(idOf("session", "s-third"));
  });

  test("a holder that is idle already is woken by a late Input", async () => {
    const bed = await newBed();
    const first = await openIdle(bed, mainRequest());
    const next = await replaceOk(bed, first);
    await until(async () => (await stateOf(bed, next)) === "running");
    bed.port.finishTurn(next);
    await until(async () => (await stateOf(bed, next)) === "idle");
    await enqueueOk(bed, first, "answer", "late");
    await until(() => texts(bed, next).includes("late"));
  });

  test("a gather that is running when the pool is disposed ends at the newest holder", async () => {
    const bed = await newBed({ originSet: false });
    const first = await openOk(bed, mainRequest());
    const second = await storeSuccessor(bed, first, "s-second");
    const held = heldGate();
    const reached = Promise.withResolvers<void>();
    const transfer = bed.delivery.transfer.bind(bed.delivery);
    bed.delivery.transfer = async (from, to, opts) => {
      reached.resolve();
      await held.opened;
      return transfer(from, to, opts);
    };
    await enqueueOk(bed, first, "answer", "late");
    await reached.promise;
    const third = await storeSuccessor(bed, second, "s-third");
    const disposing = bed.pool.dispose();
    held.open();
    await disposing;
    expect(await unreadOf(bed, third)).toEqual(["late"]);
  });

  test("a gather that fails is logged without the text and keeps the Input", async () => {
    const bed = await newBed({ originSet: false });
    const first = await openOk(bed, mainRequest());
    await storeSuccessor(bed, first, "s-next");
    bed.delivery.transfer = async () => {
      throw new TypeError("secret text");
    };
    await enqueueOk(bed, first, "answer", "late");
    await until(() => bed.logger.logs.some((l) => l.msg === "unread inputs not gathered"));
    expect(bed.logger.logs).toContainEqual({
      level: "warn",
      msg: "unread inputs not gathered",
      fields: { sessionId: first, error: "TypeError" },
    });
    expect(await unreadOf(bed, first)).toEqual(["late"]);
  });

  test("a predecessor whose Inputs cannot be moved does not hold back the others", async () => {
    const bed = await newBed();
    const first = await openIdle(bed, mainRequest());
    const second = await replaceOk(bed, first);
    const third = await replaceOk(bed, second);
    const next = await replaceOk(bed, third);
    await until(async () => (await stateOf(bed, next)) === "running");
    await leave(bed, first, "one");
    await leave(bed, second, "two");
    await leave(bed, third, "three");
    const transfer = bed.delivery.transfer.bind(bed.delivery);
    bed.delivery.transfer = async (from, to, opts) => {
      if (from === second) throw new TypeError("secret text");
      return transfer(from, to, opts);
    };
    await enqueueOk(bed, third, "answer", "late");
    await until(() => texts(bed, next).includes("late"));
    expect(texts(bed, next).slice(-3)).toEqual(["one", "three", "late"]);
    expect(await unreadOf(bed, second)).toEqual(["two"]);
    expect(bed.logger.logs).toContainEqual({
      level: "warn",
      msg: "unread inputs not gathered",
      fields: { sessionId: second, error: "TypeError" },
    });
  });

  test("Inputs of several predecessors reach the holder in queue order", async () => {
    const bed = await newBed();
    const first = await openIdle(bed, mainRequest());
    const second = await replaceOk(bed, first);
    const next = await replaceOk(bed, second);
    await until(async () => (await stateOf(bed, next)) === "running");
    await leave(bed, second, "older");
    const held = heldGate();
    const reached = Promise.withResolvers<void>();
    const transfer = bed.delivery.transfer.bind(bed.delivery);
    bed.delivery.transfer = async (from, to, opts) => {
      if (from === second) {
        reached.resolve();
        await held.opened;
      }
      return transfer(from, to, opts);
    };
    await enqueueOk(bed, first, "answer", "newer");
    await reached.promise;
    // Runs on the holder's chain, so after any delivery scheduled so far.
    await bed.pool.isQuiet(next);
    held.open();
    await until(() => texts(bed, next).includes("older") && texts(bed, next).includes("newer"));
    expect(texts(bed, next).slice(-2)).toEqual(["older", "newer"]);
  });

  test("Disposing waits for a running gather", async () => {
    const bed = await newBed({ originSet: false });
    const first = await openOk(bed, mainRequest());
    const next = await storeSuccessor(bed, first, "s-next");
    const held = heldGate();
    const reached = Promise.withResolvers<void>();
    const transfer = bed.delivery.transfer.bind(bed.delivery);
    bed.delivery.transfer = async (from, to, opts) => {
      reached.resolve();
      await held.opened;
      return transfer(from, to, opts);
    };
    await enqueueOk(bed, first, "answer", "late");
    await reached.promise;
    const order: string[] = [];
    const disposing = bed.pool.dispose().then(() => order.push("disposed"));
    await settled();
    order.push("released");
    held.open();
    await disposing;
    expect(order).toEqual(["released", "disposed"]);
    expect(await unreadOf(bed, next)).toEqual(["late"]);
  });
});

describe("Inputs that do not follow at once", () => {
  test("Old task stays behind", async () => {
    const bed = await newBed({ originSet: false });
    const first = await openOk(bed, implementerRequest({ taskId: "unit:u-1:s-1" }));
    await leave(bed, first, "task", "fix-loop:task:unit:u-1:s-1:1:1");
    await leave(bed, first, "review", "fix-loop:task:unit:u-1:s-1");
    await leave(bed, first, "note", "fix-loop:note:e-1");
    await leave(bed, first, "other", "fix-loop:task:unit:u-1:s-10:1:1");
    const next = await openOk(bed, implementerRequest({ taskId: "unit:u-1:s-2", follows: first }));
    expect(await unreadOf(bed, next)).toEqual(["note", "other"]);
    expect(await unreadOf(bed, first)).toEqual(["task", "review"]);
  });

  test("the task moves to a successor with the same task", async () => {
    const bed = await newBed({ originSet: false });
    const first = await openOk(bed, implementerRequest({ taskId: "unit:u-1:s-1" }));
    await leave(bed, first, "task", "fix-loop:task:unit:u-1:s-1:1:1");
    const next = await openOk(bed, implementerRequest({ taskId: "unit:u-1:s-1", follows: first }));
    expect(await unreadOf(bed, next)).toEqual(["task"]);
  });

  test("Input waits for a successor", async () => {
    const bed = await newBed();
    const first = await openIdle(bed, mainRequest());
    bed.port.emit(first, { kind: "exited", code: 1 });
    await until(async () => (await stateOf(bed, first)) === "failed");
    await enqueueOk(bed, first, "signal", "waiting");
    expect(await unreadOf(bed, first)).toEqual(["waiting"]);
    const next = await replaceOk(bed, first);
    await until(() => texts(bed, next).includes("waiting"));
    await schedulerPass(bed);
    expect(texts(bed, next).filter((t) => t === "waiting")).toHaveLength(1);
    expect(await stateOf(bed, first)).toBe("failed");
  });
});
