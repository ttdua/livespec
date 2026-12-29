import { afterEach, describe, expect, test } from "bun:test";
import { domainError, err, ok, type SessionId } from "@livespec/contracts";
import { ScriptedAgentSession } from "@livespec/contracts/fakes";
import { createBed, ORIGIN, type Bed, type BedOptions } from "../testing/index.ts";
import {
  enqueueOk,
  gate,
  mainRequest,
  openIdle,
  openOk,
  replaceOk,
  schedulerPass,
  scoutRequest,
  shapingRequest,
  stateOf,
  texts,
  until,
} from "../testing/support.ts";

const beds: Bed[] = [];
/** Opened before a pool is disposed, which waits for the calls they hold. */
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

const holdOf = async (bed: Bed, id: SessionId) => (await bed.repo.find(id))?.holdAfter;
const isState = (bed: Bed, id: SessionId, state: string) => async () =>
  (await stateOf(bed, id)) === state;

/** An idle main session. */
async function idleMain(options: BedOptions = {}) {
  const bed = await newBed(options);
  return { bed, id: await openIdle(bed, mainRequest()) };
}

/** A main session whose turn runs with the instruction `go`. */
async function runningMain(options: BedOptions = {}) {
  const { bed, id } = await idleMain(options);
  await enqueueOk(bed, id, "instruction", "go");
  await until(isState(bed, id, "running"));
  return { bed, id };
}

async function interruptOk(bed: Bed, id: SessionId): Promise<void> {
  expect((await bed.pool.interrupt(id)).ok).toBe(true);
}

/** A main session that waits after an interrupt. */
async function waitingMain(options: BedOptions = {}) {
  const { bed, id } = await runningMain(options);
  await interruptOk(bed, id);
  await until(isState(bed, id, "idle"));
  return { bed, id };
}

/** The agent refuses Inputs until the returned function is called, so they stay `queued`. */
function refuseInputs(bed: Bed): { accept(): void; readonly tries: () => number } {
  const deliver = bed.port.deliver.bind(bed.port);
  let tries = 0;
  bed.port.deliver = async () => {
    tries += 1;
    return err(domainError("unavailable", "scripted: busy"));
  };
  return { accept: () => void (bed.port.deliver = deliver), tries: () => tries };
}

/** The agent never answers the delivery of `text` until the test ends. */
function hangOn(bed: Bed, text: string): { readonly asked: () => boolean } {
  const deliver = bed.port.deliver.bind(bed.port);
  const held = heldGate();
  let asked = false;
  bed.port.deliver = async (s, input) => {
    if (input.text !== text) return deliver(s, input);
    asked = true;
    await held.opened;
    return ok("steered");
  };
  return { asked: () => asked };
}

/** Records the cancels; with `ends` false the turn goes on until `endTurn`. */
function cancels(bed: Bed, ends = true) {
  const interrupt = bed.port.interrupt.bind(bed.port);
  const sent: SessionId[] = [];
  bed.port.interrupt = async (s) => {
    const state = await bed.port.state(s);
    if (state.ok && state.value === "running") sent.push(s);
    return ends ? interrupt(s) : ok(undefined);
  };
  return { sent, endTurn: (s: SessionId) => interrupt(s) };
}

describe("waiting after an interrupt", () => {
  test("Queued signal does not restart the session", async () => {
    const { bed, id } = await runningMain();
    const agent = refuseInputs(bed);
    await enqueueOk(bed, id, "signal", "before");
    agent.accept();
    await interruptOk(bed, id);
    await until(isState(bed, id, "idle"));
    await enqueueOk(bed, id, "signal", "after");
    await schedulerPass(bed);
    expect(await stateOf(bed, id)).toBe("idle");
    expect(texts(bed, id)).toEqual(["go"]);
  });

  test("Milestone queued before the interrupt waits", async () => {
    const { bed, id } = await runningMain();
    const asked = bed.decider.requests.length;
    const input = await enqueueOk(bed, id, "answer", "approved", { kind: "gate", id: "g-1" });
    await interruptOk(bed, id);
    await until(isState(bed, id, "idle"));
    await enqueueOk(bed, id, "notice", "poke");
    await schedulerPass(bed);
    expect(await stateOf(bed, id)).toBe("idle");
    const stored = await bed.queue.get(input.id);
    expect(stored.ok && stored.value.state).toBe("queued");
    expect(bed.decider.requests).toHaveLength(asked);
  });

  test("Instruction during the ending turn", async () => {
    const { bed, id } = await runningMain();
    const agent = cancels(bed, false);
    await interruptOk(bed, id);
    await enqueueOk(bed, id, "instruction", "next");
    await schedulerPass(bed);
    expect(texts(bed, id)).toEqual(["go"]);
    await agent.endTurn(id);
    await until(() => texts(bed, id).length === 2);
    await until(isState(bed, id, "running"));
    await schedulerPass(bed);
    expect(texts(bed, id)).toEqual(["go", "next"]);
    expect(await holdOf(bed, id)).toBeNull();
  });

  test("an instruction waits for the ending turn while the stored state still reads idle", async () => {
    const { bed, id } = await idleMain();
    const agent = cancels(bed, false);
    const deliver = bed.port.deliver.bind(bed.port);
    const [before, after] = [heldGate(), heldGate()];
    bed.port.deliver = async (s, input) => {
      if (input.text !== "go") return deliver(s, input);
      await before.opened;
      const result = await deliver(s, input);
      await after.opened;
      return result;
    };
    const pending = [enqueueOk(bed, id, "instruction", "go")];
    // Its delivery is on the chain ahead of the turn's start.
    await until(async () => (await bed.queue.list({ sessionId: id })).length === 1);
    await until(() => bed.deps.pools.slots.held().length === 1);
    pending.push(enqueueOk(bed, id, "notice", "poke"));
    await until(async () => (await bed.queue.list({ sessionId: id })).length === 2);
    before.open();
    await until(() => texts(bed, id).length === 1);
    await interruptOk(bed, id);
    pending.push(enqueueOk(bed, id, "instruction", "next"));
    await until(async () => (await bed.queue.list({ sessionId: id })).length === 3);
    after.open();
    await Promise.all(pending);
    await schedulerPass(bed);
    expect(texts(bed, id)).toEqual(["go"]);
    await agent.endTurn(id);
    await until(() => texts(bed, id).length === 3);
    expect(texts(bed, id)).toEqual(["go", "poke", "next"]);
  });

  test("New instruction ends the wait", async () => {
    const { bed, id } = await runningMain();
    const agent = refuseInputs(bed);
    await enqueueOk(bed, id, "signal", "earlier");
    agent.accept();
    await interruptOk(bed, id);
    await enqueueOk(bed, id, "instruction", "go on");
    await until(() => texts(bed, id).length === 3);
    expect(texts(bed, id)).toEqual(["go", "earlier", "go on"]);
    expect(await holdOf(bed, id)).toBeNull();
  });

  test("a gate answer ends the wait behind a queued notice", async () => {
    const { bed, id } = await waitingMain();
    await enqueueOk(bed, id, "notice", "fyi");
    await enqueueOk(bed, id, "answer", "approved", { kind: "gate", id: "g-1" });
    await until(() => texts(bed, id).length === 3);
    expect(texts(bed, id)).toEqual(["go", "fyi", "approved"]);
  });
});

describe("scope of the wait", () => {
  test("Wait survives a restart", async () => {
    const { bed: first, id } = await runningMain({ sqlite: true });
    const unread = await enqueueOk(first, id, "instruction", "unread");
    await until(() => texts(first, id).length === 2);
    await interruptOk(first, id);
    await until(isState(first, id, "idle"));
    await enqueueOk(first, id, "signal", "queued");
    const delivered = await first.queue.get(unread.id);
    expect(delivered.ok && delivered.value.state).toBe("delivered");
    await first.pool.dispose();

    const port = new ScriptedAgentSession();
    const next = await createBed({ continueFrom: { ...first.shared, port }, originSet: false });
    beds.push(next);
    await next.pool.recover(ORIGIN);
    await enqueueOk(next, id, "notice", "poke");
    await schedulerPass(next);
    expect(await stateOf(next, id)).toBe("idle");
    expect(texts(next, id)).toEqual([]);
    await enqueueOk(next, id, "instruction", "go on");
    await until(() => texts(next, id).length === 4);
    expect(texts(next, id)).toEqual(["unread", "queued", "poke", "go on"]);
  });

  test("Replacement does not wait", async () => {
    const { bed, id } = await waitingMain();
    await enqueueOk(bed, id, "signal", "queued");
    const next = await replaceOk(bed, id);
    await until(() => texts(bed, next).length === 2);
    expect(texts(bed, next)[0]).toBe("queued");
    expect(texts(bed, next)[1]).toContain("which was replaced");
  });

  test("A replacement that inherits the wait keeps waiting", async () => {
    const { bed, id } = await waitingMain();
    await enqueueOk(bed, id, "signal", "queued");
    const hold = await holdOf(bed, id);
    const next = await replaceOk(bed, id, { inheritWait: true });
    await until(isState(bed, next, "idle"));
    await enqueueOk(bed, next, "signal", "later");
    await schedulerPass(bed);
    expect(texts(bed, next)).toEqual([]);
    expect(await holdOf(bed, next)).toBe(hold ?? Number.NaN);
    await enqueueOk(bed, next, "instruction", "go on");
    await until(() => texts(bed, next).length === 4);
    expect(texts(bed, next)[0]).toBe("queued");
    expect(texts(bed, next).slice(2)).toEqual(["later", "go on"]);
  });

  test("Interrupt of an idle session starts no wait", async () => {
    const { bed, id } = await idleMain();
    await interruptOk(bed, id);
    expect(await holdOf(bed, id)).toBeNull();
    await enqueueOk(bed, id, "signal", "work");
    await until(() => texts(bed, id).length === 1);
  });

  test("Earlier wait is kept", async () => {
    const { bed, id } = await waitingMain();
    const hold = await holdOf(bed, id);
    await enqueueOk(bed, id, "signal", "one");
    await interruptOk(bed, id);
    await enqueueOk(bed, id, "signal", "two");
    await schedulerPass(bed);
    expect(texts(bed, id)).toEqual(["go"]);
    expect(await holdOf(bed, id)).toBe(hold);
  });

  test("Turn ended just before the interrupt", async () => {
    const { bed, id } = await runningMain();
    const agent = refuseInputs(bed);
    await enqueueOk(bed, id, "signal", "queued");
    agent.accept();
    const setState = bed.repo.setState.bind(bed.repo);
    const write = heldGate();
    bed.repo.setState = async (...a) => {
      await write.opened;
      return setState(...a);
    };
    bed.port.finishTurn(id);
    expect(await stateOf(bed, id)).toBe("running");
    await interruptOk(bed, id);
    expect(await holdOf(bed, id)).toBeNull();
    write.open();
    await until(() => texts(bed, id).length === 2);
    expect(texts(bed, id)).toEqual(["go", "queued"]);
  });

  test("a turn that ends while its state is read starts no wait", async () => {
    const { bed, id } = await runningMain();
    const state = bed.port.state.bind(bed.port);
    bed.port.state = async (s) => {
      const read = await state(s);
      bed.port.finishTurn(s);
      return read;
    };
    const ends: string[] = [];
    bed.port.subscribe(id, (u) => {
      if (u.kind === "turn-ended") ends.push(u.reason);
    });
    await interruptOk(bed, id);
    expect(ends).toEqual(["completed"]);
    expect(await holdOf(bed, id)).toBeNull();
    await enqueueOk(bed, id, "signal", "work");
    await until(() => texts(bed, id).length === 2);
  });

  test("a failed interrupt starts no wait", async () => {
    const { bed, id } = await runningMain();
    bed.port.interrupt = async () => err(domainError("failed", "scripted"));
    const done = await bed.pool.interrupt(id);
    expect(!done.ok && done.error.code).toBe("unavailable");
    expect(await holdOf(bed, id)).toBeNull();
    await enqueueOk(bed, id, "signal", "work");
    expect(texts(bed, id)).toEqual(["go", "work"]);
  });

  test("an interrupt that throws starts no wait", async () => {
    const { bed, id } = await runningMain();
    bed.port.interrupt = async () => {
      throw new Error("scripted");
    };
    await expect(bed.pool.interrupt(id)).rejects.toThrow("scripted");
    expect(await holdOf(bed, id)).toBeNull();
  });

  test("an interrupted Shaping session does not wait", async () => {
    const bed = await newBed();
    const id = await openIdle(bed, shapingRequest());
    await enqueueOk(bed, id, "instruction", "go");
    await until(isState(bed, id, "running"));
    await interruptOk(bed, id);
    await until(isState(bed, id, "idle"));
    await enqueueOk(bed, id, "signal", "work");
    await until(() => texts(bed, id).length === 2);
  });

  test("two interrupts at once leave no wait on an idle session", async () => {
    const { bed, id } = await idleMain();
    await Promise.all([interruptOk(bed, id), interruptOk(bed, id), interruptOk(bed, id)]);
    expect(await holdOf(bed, id)).toBeNull();
  });

  test("an instruction released during an interrupt keeps the session released", async () => {
    const { bed, id } = await waitingMain();
    const state = bed.port.state.bind(bed.port);
    const answered = heldGate();
    let asked = false;
    bed.port.state = async (s) => {
      const read = await state(s);
      if (asked) return read;
      asked = true;
      await answered.opened;
      return read;
    };
    const interrupted = bed.pool.interrupt(id);
    await until(() => asked);
    await enqueueOk(bed, id, "instruction", "go on");
    await until(() => texts(bed, id).length === 2);
    answered.open();
    expect((await interrupted).ok).toBe(true);
    expect(await holdOf(bed, id)).toBeNull();
    await enqueueOk(bed, id, "signal", "more");
    await until(() => texts(bed, id).length === 3);
  });
});

describe("an earlier wait that ends as an interrupt starts", () => {
  test("it does not come back when no turn runs", async () => {
    const { bed, id } = await waitingMain();
    const list = bed.deps.queue.list.bind(bed.deps.queue);
    const read = heldGate();
    let asked = false;
    Object.assign(bed.deps.queue, {
      list: async (...a: Parameters<typeof list>) => {
        const found = await list(...a);
        if (asked || a[1]?.states?.includes("delivered") !== true) return found;
        asked = true;
        await read.opened;
        return found;
      },
    });
    const interrupted = bed.pool.interrupt(id);
    await until(() => asked);
    await enqueueOk(bed, id, "instruction", "go on");
    await until(isState(bed, id, "running"));
    bed.port.finishTurn(id);
    await until(isState(bed, id, "idle"));
    read.open();
    expect((await interrupted).ok).toBe(true);
    expect(await holdOf(bed, id)).toBeNull();
    await enqueueOk(bed, id, "signal", "more");
    await until(() => texts(bed, id).length === 3);
  });
});

describe("a turn released while an interrupt is on its way", () => {
  test("it is cancelled and leaves the session waiting", async () => {
    const { bed, id } = await waitingMain();
    const state = bed.port.state.bind(bed.port);
    const reading = heldGate();
    let asked = false;
    bed.port.state = async (s) => {
      if (!asked) {
        asked = true;
        await reading.opened;
      }
      return state(s);
    };
    const interrupted = bed.pool.interrupt(id);
    await until(() => asked);
    await enqueueOk(bed, id, "instruction", "go on");
    await until(isState(bed, id, "running"));
    reading.open();
    expect((await interrupted).ok).toBe(true);
    await until(isState(bed, id, "idle"));
    expect(await holdOf(bed, id)).not.toBeNull();
    await enqueueOk(bed, id, "signal", "more");
    await schedulerPass(bed);
    expect(texts(bed, id)).toEqual(["go", "go on"]);
  });
});

describe("an interrupt does not wait for the agent", () => {
  test("Unanswered steering request", async () => {
    const { bed, id } = await runningMain();
    const hung = hangOn(bed, "steer");
    const agent = cancels(bed);
    void enqueueOk(bed, id, "signal", "steer");
    await until(hung.asked);
    await interruptOk(bed, id);
    expect(agent.sent).toEqual([id]);
  });

  test("Second Input of a wake hangs", async () => {
    const bed = await newBed({ originSet: false });
    const id = await openOk(bed, mainRequest());
    await enqueueOk(bed, id, "instruction", "first");
    await enqueueOk(bed, id, "instruction", "second");
    const hung = hangOn(bed, "second");
    const agent = cancels(bed);
    bed.origin.set(ORIGIN);
    await until(hung.asked);
    expect(await stateOf(bed, id)).toBe("running");
    await interruptOk(bed, id);
    expect(agent.sent).toEqual([id]);
  });

  test("an answer enqueued during a hung steering request is stored", async () => {
    const { bed, id } = await runningMain();
    const hung = hangOn(bed, "steer");
    void enqueueOk(bed, id, "signal", "steer");
    await until(hung.asked);
    void enqueueOk(bed, id, "answer", "yes", { kind: "gate", id: "g-1" });
    await until(async () => (await bed.queue.list({ sessionId: id })).length === 3);
    const stored = (await bed.queue.list({ sessionId: id })).find((i) => i.text === "yes");
    if (stored === undefined) throw new Error("not stored");
    expect((await bed.repo.triggerOf(stored.id))?.trigger).toEqual({ kind: "gate", id: "g-1" });
  });

  test("a second interrupt is sent while a subagent's stop hangs", async () => {
    const bed = await newBed({
      models: [
        { id: "model-a", tier: "deep" },
        { id: "model-b", tier: "basic" },
      ],
    });
    const main = await openIdle(bed, mainRequest());
    const sub = await openIdle(bed, scoutRequest());
    for (const id of [main, sub]) {
      await enqueueOk(bed, id, "instruction", "go");
      await until(isState(bed, id, "running"));
    }
    const close = bed.port.close.bind(bed.port);
    const closing = heldGate();
    let asked = false;
    bed.port.close = async (s) => {
      asked = true;
      await closing.opened;
      return close(s);
    };
    const agent = cancels(bed);
    const first = bed.pool.interrupt(main);
    await until(() => asked);
    await enqueueOk(bed, main, "instruction", "again");
    await until(() => texts(bed, main).length === 2);
    const second = bed.pool.interrupt(main);
    await until(() => agent.sent.length === 2);
    expect(agent.sent).toEqual([main, main]);
    closing.open();
    expect([(await first).ok, (await second).ok]).toEqual([true, true]);
  });
});

describe("stopping the running subagents", () => {
  /** A running main session with two running subagents. */
  async function withSubagents() {
    const bed = await newBed({
      models: [
        { id: "model-a", tier: "deep" },
        { id: "model-b", tier: "basic" },
      ],
    });
    const main = await openIdle(bed, mainRequest());
    const first = await openIdle(bed, scoutRequest());
    const second = await openIdle(bed, scoutRequest({ taskId: "task-2" }));
    for (const id of [main, first, second]) {
      await enqueueOk(bed, id, "instruction", "go");
      await until(isState(bed, id, "running"));
    }
    return { bed, main, first, second };
  }

  test("Hung subagent does not hold the interrupt", async () => {
    const { bed, main, first, second } = await withSubagents();
    const hung = hangOn(bed, "steer");
    void enqueueOk(bed, first, "signal", "steer");
    await until(hung.asked);
    const ends: string[] = [];
    bed.port.subscribe(main, (u) => {
      if (u.kind === "turn-ended") ends.push(u.reason);
    });
    let answered = false;
    void interruptOk(bed, main).then(() => (answered = true));
    await until(() => answered);
    await until(isState(bed, main, "idle"));
    expect(ends).toEqual(["interrupted"]);
    await until(isState(bed, second, "closed"));
    expect(await stateOf(bed, first)).toBe("running");
    for (const g of gates) g.open();
    await until(isState(bed, first, "closed"));
  });

  const failuresOf = (bed: Bed, msg: string) =>
    bed.logger.logs.filter((l) => l.msg === msg).map((l) => l.fields);

  test("a stop that throws is logged and the others are stopped", async () => {
    const { bed, main, first, second } = await withSubagents();
    const close = bed.port.close.bind(bed.port);
    bed.port.close = async (s) => {
      if (s === first) throw new TypeError("secret in the message");
      return close(s);
    };
    await interruptOk(bed, main);
    await until(isState(bed, second, "closed"));
    await until(() => failuresOf(bed, "subagent stop failed").length === 1);
    expect(failuresOf(bed, "subagent stop failed")).toEqual([
      { sessionId: first, error: "TypeError" },
    ]);
    bed.port.close = close;
  });

  test("a failed listing of the subagents is logged", async () => {
    const { bed, main } = await withSubagents();
    bed.repo.listBySubject = async () => {
      throw new TypeError("secret in the message");
    };
    await interruptOk(bed, main);
    await until(() => failuresOf(bed, "subagent listing failed").length === 1);
    expect(failuresOf(bed, "subagent listing failed")).toEqual([
      { sessionId: main, error: "TypeError" },
    ]);
  });

  test("an interrupt during dispose does nothing", async () => {
    const { bed, id } = await runningMain();
    const agent = cancels(bed);
    const disposing = bed.pool.dispose();
    await interruptOk(bed, id);
    await disposing;
    expect(agent.sent).toEqual([]);
    expect(await holdOf(bed, id)).toBeNull();
  });

  test("an interrupt queued before dispose still cancels, and its stops are awaited", async () => {
    const { bed, main, first, second } = await withSubagents();
    const agent = cancels(bed);
    const list = bed.repo.listBySubject.bind(bed.repo);
    const listing = heldGate();
    bed.repo.listBySubject = async (subject) => {
      await listing.opened;
      return list(subject);
    };
    const interrupted = interruptOk(bed, main);
    let disposed = false;
    const disposing = bed.pool.dispose().then(() => (disposed = true));
    await interrupted;
    expect(agent.sent).toEqual([main]);
    for (let i = 0; i < 20; i++) await Bun.sleep(0);
    expect(disposed).toBe(false);
    listing.open();
    await disposing;
    expect([await stateOf(bed, first), await stateOf(bed, second)]).toEqual(["closed", "closed"]);
  });

  test("dispose waits for the stops an interrupt left running", async () => {
    const { bed, main, first, second } = await withSubagents();
    const list = bed.repo.listBySubject.bind(bed.repo);
    const listing = heldGate();
    bed.repo.listBySubject = async (subject) => {
      await listing.opened;
      return list(subject);
    };
    await interruptOk(bed, main);
    let disposed = false;
    const disposing = bed.pool.dispose().then(() => (disposed = true));
    for (let i = 0; i < 20; i++) await Bun.sleep(0);
    expect(disposed).toBe(false);
    listing.open();
    await disposing;
    expect([await stateOf(bed, first), await stateOf(bed, second)]).toEqual(["closed", "closed"]);
  });
});

describe("a delivery under way", () => {
  test("an interrupt stops the rest of the batch", async () => {
    const { bed, id } = await runningMain();
    const agent = refuseInputs(bed);
    await enqueueOk(bed, id, "signal", "one");
    await enqueueOk(bed, id, "signal", "two");
    agent.accept();
    const deliver = bed.port.deliver.bind(bed.port);
    const answer = heldGate();
    let asked = false;
    bed.port.deliver = async (s, input) => {
      if (input.text !== "one") return deliver(s, input);
      asked = true;
      await answer.opened;
      return ok("steered");
    };
    const batch = enqueueOk(bed, id, "notice", "three");
    await until(() => asked);
    await interruptOk(bed, id);
    answer.open();
    await batch;
    await until(isState(bed, id, "idle"));
    await schedulerPass(bed);
    expect(texts(bed, id)).toEqual(["go"]);
  });

  test("a milestone stored after the milestone check is not handed over", async () => {
    const { bed, id } = await runningMain();
    const deliver = bed.deps.delivery.deliver.bind(bed.deps.delivery);
    let late: Promise<unknown> | undefined;
    Object.assign(bed.deps.delivery, {
      deliver: async (...a: Parameters<typeof deliver>) => {
        if (late === undefined) {
          late = enqueueOk(bed, id, "answer", "approved", { kind: "gate", id: "g-1" });
          await until(async () => (await bed.queue.list({ sessionId: id })).length === 3);
        }
        return deliver(...a);
      },
    });
    await enqueueOk(bed, id, "signal", "work");
    await late;
    expect(texts(bed, id)).toEqual(["go", "work"]);
  });

  test("an Input held back during an interrupt that fails is delivered after it", async () => {
    const { bed, id } = await runningMain();
    const answer = heldGate();
    let asked = false;
    bed.port.interrupt = async () => {
      asked = true;
      await answer.opened;
      return err(domainError("failed", "scripted"));
    };
    const interrupted = bed.pool.interrupt(id);
    await until(() => asked);
    await enqueueOk(bed, id, "signal", "work");
    expect(texts(bed, id)).toEqual(["go"]);
    answer.open();
    expect((await interrupted).ok).toBe(false);
    await until(() => texts(bed, id).length === 2);
  });
});

describe("the shown wait", () => {
  /** What a reader finds each time the session's state is published. */
  function shownWaits(bed: Bed, id: SessionId): (boolean | undefined)[] {
    const seen: (boolean | undefined)[] = [];
    bed.bus.subscribe("session.state-changed", async (e) => {
      if (e.payload.sessionId === id) seen.push((await bed.pool.session(id))?.held);
    });
    return seen;
  }

  test("its end is published while no slot is free", async () => {
    const { bed, id } = await waitingMain();
    bed.deps.pools.slots.acquire = async () => err(domainError("no-free-slot", "scripted: full"));
    const seen = shownWaits(bed, id);
    await enqueueOk(bed, id, "answer", "yes");
    await until(async () => (await holdOf(bed, id)) === null);
    await schedulerPass(bed);
    expect(await stateOf(bed, id)).toBe("idle");
    expect(seen).toEqual([false]);
  });

  test("one put back after a failed interrupt is published", async () => {
    const { bed, id } = await runningMain();
    const seen = shownWaits(bed, id);
    bed.port.interrupt = async () => err(domainError("failed", "scripted"));
    expect((await bed.pool.interrupt(id)).ok).toBe(false);
    await until(() => seen.length > 0);
    expect(seen).toEqual([false]);
  });
});

describe("one Input per wake", () => {
  test("a notice before an answer wakes the session", async () => {
    const { bed, id } = await idleMain();
    await enqueueOk(bed, id, "notice", "fyi");
    await enqueueOk(bed, id, "answer", "yes");
    await until(() => texts(bed, id).length === 2);
    expect(texts(bed, id)).toEqual(["fyi", "yes"]);
  });

  test("a refusing port is not retried in a loop", async () => {
    const { bed, id } = await idleMain();
    const agent = refuseInputs(bed);
    await enqueueOk(bed, id, "instruction", "go");
    await until(() => agent.tries() > 0);
    await schedulerPass(bed);
    const tries = agent.tries();
    await schedulerPass(bed);
    await schedulerPass(bed);
    expect(agent.tries()).toBe(tries);
    expect(bed.deps.pools.slots.held()).toHaveLength(0);
  });
});
