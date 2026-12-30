import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { idOf } from "@livespec/contracts";
import type { OutboxTables } from "@livespec/store";
import { createTestStore } from "@livespec/store/testing";
import { defined } from "../delivery-fixtures.ts";
import { INPUT_STATES, type Input } from "../../src/domain/values.ts";
import { sqliteInputsRepositories } from "../../src/store/index.ts";
import type { NewInputRecord } from "../../src/store/input-repository.ts";
import { inputsMigrations } from "../../src/store/migrations.ts";
import type { InputsTables } from "../../src/store/schema.ts";

type Db = OutboxTables & InputsTables;
let store: Awaited<ReturnType<typeof createTestStore<Db>>>;
let repo: ReturnType<typeof sqliteInputsRepositories>["inputs"];

beforeEach(async () => {
  store = await createTestStore<Db>({ modules: [inputsMigrations] });
  repo = sqliteInputsRepositories(store.db).inputs;
});
afterEach(() => store.dispose());

const S1 = idOf("session", "s1");
const S2 = idOf("session", "s2");
const at = (n: number) => new Date(1000 + n);

let n = 0;
function record(over: Partial<NewInputRecord> = {}): NewInputRecord {
  n += 1;
  return {
    id: idOf("input", `i${n}`),
    projectId: idOf("project", "p1"),
    sessionId: S1,
    class: "instruction",
    text: `text ${n}`,
    idempotencyKey: `key-${n}`,
    enqueuedAt: at(n),
    ...over,
  };
}

const ref = (i: Input) => ({ id: i.id, projectId: i.projectId });

const put = async (over: Partial<NewInputRecord> = {}): Promise<Input> =>
  (await repo.insertOrGet(record(over))).input;

describe("insertOrGet", () => {
  test("repeated key returns the first row and adds no transition", async () => {
    const first = await repo.insertOrGet(record({ idempotencyKey: "k" }));
    expect(first.added).toBe(true);
    expect(first.input.state).toBe("queued");
    const second = await repo.insertOrGet(record({ idempotencyKey: "k", text: "other" }));
    expect(second.added).toBe(false);
    expect(second.input).toEqual(first.input);
    const history = await repo.history(first.input.id);
    expect(history).toEqual([{ kind: "queued", sessionId: S1, at: first.input.enqueuedAt }]);
  });
});

describe("listBySession", () => {
  test("returns position order across classes, filtered by state and session", async () => {
    const a = await put({ class: "notice" });
    const b = await put({ class: "answer" });
    await put({ sessionId: S2 });
    const c = await put({ class: "signal" });
    await repo.markDelivered(b.id, S1, "started", at(50));
    expect((await repo.listBySession(S1, ["queued"])).map((i) => i.id)).toEqual([a.id, c.id]);
    expect((await repo.listBySession(S1, ["queued", "delivered"])).map((i) => i.id)).toEqual([
      a.id,
      b.id,
      c.id,
    ]);
  });
});

describe("listByProject", () => {
  const P1 = idOf("project", "p-1");
  const P2 = idOf("project", "p-2");

  test("returns the project's Inputs in position order", async () => {
    const a = await put({ projectId: P1, sessionId: S1 });
    await put({ projectId: P2, sessionId: S1 });
    const c = await put({ projectId: P1, sessionId: S2 });
    expect((await repo.listByProject(P1, INPUT_STATES)).map((i) => i.id)).toEqual([a.id, c.id]);
    expect(await repo.listByProject(P1, [])).toEqual([]);
  });
});

describe("hasQueuedWaking", () => {
  test("is true only for a queued non-notice Input of the session", async () => {
    expect(await repo.hasQueuedWaking(S1)).toBe(false);
    await put({ class: "notice" });
    await put({ class: "signal", sessionId: S2 });
    expect(await repo.hasQueuedWaking(S1)).toBe(false);
    const w = await put({ class: "answer" });
    expect(await repo.hasQueuedWaking(S1)).toBe(true);
    await repo.markDelivered(w.id, S1, "started", at(60));
    expect(await repo.hasQueuedWaking(S1)).toBe(false);
  });
});

describe("markDelivered", () => {
  test("records the delivery result", async () => {
    const a = await put();
    expect(await repo.markDelivered(a.id, S1, "steered", at(10))).toBe(true);
    expect((await repo.find(a.id))?.state).toBe("delivered");
    const last = (await repo.history(a.id)).at(-1);
    expect(last).toEqual({ kind: "delivered", sessionId: S1, at: at(10), delivery: "steered" });
  });

  test("markDelivered returns false once the row moved", async () => {
    const a = await put();
    await repo.transfer(S1, S2, at(5));
    expect(await repo.markDelivered(a.id, S1, "started", at(6))).toBe(false);
    expect((await repo.history(a.id)).map((t) => t.kind)).toEqual(["queued", "transferred"]);
  });
});

describe("markRead", () => {
  test("empty list is a no-op", async () => {
    expect(await repo.markRead([], S1, at(1))).toEqual([]);
  });

  test("ignores ids not delivered for that session and returns those marked", async () => {
    const a = await put();
    const b = await put();
    const c = await put({ sessionId: S2 });
    await repo.markDelivered(a.id, S1, "started", at(10));
    await repo.markDelivered(c.id, S2, "started", at(10));
    expect(await repo.markRead([a.id, b.id, c.id], S1, at(11))).toEqual([ref(a)]);
    expect((await repo.find(a.id))?.state).toBe("read");
    expect((await repo.find(b.id))?.state).toBe("queued");
    expect((await repo.find(c.id))?.state).toBe("delivered");
    expect((await repo.history(a.id)).map((t) => t.kind)).toEqual(["queued", "delivered", "read"]);
  });
});

describe("acknowledge", () => {
  test("sets acknowledged and appends a transition", async () => {
    const a = await put();
    await repo.markDelivered(a.id, S1, "started", at(10));
    await repo.acknowledge(a.id, at(12));
    expect((await repo.find(a.id))?.state).toBe("acknowledged");
    expect((await repo.history(a.id)).at(-1)).toEqual({
      kind: "acknowledged",
      sessionId: S1,
      at: at(12),
    });
  });
});

describe("acknowledge with a line", () => {
  test("stores the line and find returns it", async () => {
    const a = await put();
    await repo.markDelivered(a.id, S1, "started", at(10));
    await repo.acknowledge(a.id, at(12), "on it");
    expect((await repo.find(a.id))?.ackLine).toBe("on it");
  });

  test("without a line the key is absent", async () => {
    const a = await put();
    await repo.markDelivered(a.id, S1, "started", at(10));
    await repo.acknowledge(a.id, at(12));
    expect(Object.hasOwn((await repo.find(a.id)) ?? {}, "ackLine")).toBe(false);
  });
});

describe("oldestUnacknowledged", () => {
  test("returns the lowest-position delivered or read instruction", async () => {
    const answer = await put({ class: "answer" });
    await put(); // stays queued
    const done = await put();
    const read = await put();
    const later = await put();
    await repo.markDelivered(answer.id, S1, "started", at(10));
    await repo.markDelivered(done.id, S1, "started", at(10));
    await repo.acknowledge(done.id, at(11));
    await repo.markDelivered(read.id, S1, "started", at(10));
    await repo.markRead([read.id], S1, at(11));
    await repo.markDelivered(later.id, S1, "started", at(10));
    expect((await repo.oldestUnacknowledged(S1))?.id).toBe(read.id);
    await repo.acknowledge(read.id, at(12));
    expect((await repo.oldestUnacknowledged(S1))?.id).toBe(later.id);
  });

  test("is undefined when nothing qualifies or for another session", async () => {
    const a = await put();
    expect(await repo.oldestUnacknowledged(S1)).toBeUndefined();
    await repo.markDelivered(a.id, S1, "started", at(10));
    expect(await repo.oldestUnacknowledged(S2)).toBeUndefined();
  });
});

describe("oldestUnacknowledged limited to key prefixes", () => {
  const delivered = async (idempotencyKey: string) => {
    const input = await put({ idempotencyKey });
    await repo.markDelivered(input.id, S1, "started", at(10));
    return input.id;
  };
  const oldest = async (prefixes: readonly string[]) =>
    (await repo.oldestUnacknowledged(S1, prefixes))?.id;

  test.each(["a%", "a_"])("matches the prefix %j literally", async (prefix) => {
    await delivered("abc:1");
    const literal = await delivered(`${prefix}:2`);
    expect(await oldest([prefix])).toBe(literal);
  });

  test("takes the lowest position among several prefixes", async () => {
    await delivered("change:c1:context");
    const first = await delivered("request:r1:msg:1");
    await delivered("chat:p1:m1:1:c1");
    expect(await oldest(["chat:", "request:"])).toBe(first);
  });

  test("matches nothing with an empty list", async () => {
    await delivered("chat:p1:m1:1:c1");
    expect(await oldest([])).toBeUndefined();
  });
});

describe("acknowledge guard", () => {
  test("a repeat or a queued Input appends no transition", async () => {
    const a = await put();
    await repo.acknowledge(a.id, at(9));
    expect((await repo.find(a.id))?.state).toBe("queued");
    await repo.markDelivered(a.id, S1, "started", at(10));
    await repo.acknowledge(a.id, at(11));
    await repo.acknowledge(a.id, at(12));
    expect((await repo.history(a.id)).map((t) => t.kind)).toEqual([
      "queued",
      "delivered",
      "acknowledged",
    ]);
  });
});

describe("transfer", () => {
  test("moves only queued and delivered, in position order, keeping history", async () => {
    const a = await put();
    const b = await put();
    const c = await put();
    const d = await put();
    await repo.markDelivered(b.id, S1, "started", at(10));
    await repo.markDelivered(c.id, S1, "started", at(10));
    await repo.markRead([c.id], S1, at(11));
    await repo.markDelivered(d.id, S1, "started", at(10));
    await repo.acknowledge(d.id, at(11));
    expect(await repo.transfer(S1, S2, at(20))).toEqual([ref(a), ref(b)]);
    const moved = await repo.find(b.id);
    expect(moved?.state).toBe("queued");
    expect(moved?.sessionId).toBe(S2);
    expect((await repo.find(c.id))?.sessionId).toBe(S1);
    expect((await repo.find(d.id))?.sessionId).toBe(S1);
    expect(await repo.history(b.id)).toEqual([
      { kind: "queued", sessionId: S1, at: b.enqueuedAt },
      { kind: "delivered", sessionId: S1, at: at(10), delivery: "started" },
      { kind: "transferred", sessionId: S2, at: at(20) },
    ]);
  });

  test("leaves the Inputs the caller keeps, judged on the full row", async () => {
    const a = await put({ class: "signal" });
    const b = await put();
    await repo.markDelivered(a.id, S1, "started", at(10));
    const keep = (i: Input) => i.class === "signal" && i.state === "delivered";
    expect(await repo.transfer(S1, S2, at(20), keep)).toEqual([ref(b)]);
    expect(await repo.find(a.id)).toEqual({ ...a, state: "delivered" });
    expect((await repo.history(a.id)).map((t) => t.kind)).toEqual(["queued", "delivered"]);
  });

  test("returns an empty list when nothing is transferable", async () => {
    expect(await repo.transfer(S1, S2, at(1))).toEqual([]);
  });
});

describe("requeue", () => {
  test("sets only delivered Inputs of the session back to queued, in position order", async () => {
    const a = await put();
    const b = await put();
    const c = await put();
    const d = await put({ sessionId: S2 });
    await repo.markDelivered(a.id, S1, "started", at(10));
    await repo.markDelivered(b.id, S1, "started", at(10));
    await repo.markRead([b.id], S1, at(11));
    await repo.markDelivered(d.id, S2, "started", at(10));
    expect(await repo.requeue(S1, at(20))).toEqual([ref(a)]);
    expect((await repo.find(a.id))?.state).toBe("queued");
    expect((await repo.find(b.id))?.state).toBe("read");
    expect((await repo.find(c.id))?.state).toBe("queued");
    expect((await repo.find(d.id))?.state).toBe("delivered");
    expect(await repo.history(a.id)).toEqual([
      { kind: "queued", sessionId: S1, at: a.enqueuedAt },
      { kind: "delivered", sessionId: S1, at: at(10), delivery: "started" },
      { kind: "requeued", sessionId: S1, at: at(20) },
    ]);
    expect(await repo.history(d.id)).toHaveLength(2);
  });

  test("returns an empty list when nothing is delivered", async () => {
    await put();
    expect(await repo.requeue(S1, at(1))).toEqual([]);
  });
});

describe("history", () => {
  test("is in seq order with delivery only on delivered", async () => {
    const a = await put();
    await repo.markDelivered(a.id, S1, "started", at(10));
    await repo.markRead([a.id], S1, at(11));
    const h = await repo.history(a.id);
    expect(h.map((t) => t.kind)).toEqual(["queued", "delivered", "read"]);
    expect(h.map((t) => t.delivery)).toEqual([undefined, "started", undefined]);
    expect("delivery" in defined(h[0])).toBe(false);
  });
});

describe("corrupt rows", () => {
  test("a stored invalid project or session id throws naming the input", async () => {
    const a = await put();
    await store.db
      .updateTable("inputs")
      .set({ project_id: "bad id" })
      .where("id", "=", a.id)
      .execute();
    await expect(repo.find(a.id)).rejects.toThrow(`corrupt input ${a.id}: invalid project id`);
    await store.db
      .updateTable("inputs")
      .set({ project_id: a.projectId, session_id: "bad id" })
      .where("id", "=", a.id)
      .execute();
    await expect(repo.find(a.id)).rejects.toThrow(`corrupt input ${a.id}: invalid session id`);
  });

  test("a stored unknown class throws naming the id", async () => {
    const a = await put();
    await store.db.updateTable("inputs").set({ class: "bogus" }).where("id", "=", a.id).execute();
    await expect(repo.find(a.id)).rejects.toThrow(a.id);
  });
});

describe("corrupt enum columns", () => {
  test("a stored unknown state throws naming the id", async () => {
    const a = await put();
    await store.db.updateTable("inputs").set({ state: "bogus" }).where("id", "=", a.id).execute();
    await expect(repo.find(a.id)).rejects.toThrow(`corrupt input ${a.id}`);
  });

  test("a stored unknown transition kind or delivery throws naming the id", async () => {
    const a = await put();
    await store.db.updateTable("input_transitions").set({ kind: "bogus" }).execute();
    await expect(repo.history(a.id)).rejects.toThrow(`corrupt input ${a.id}`);
    await store.db
      .updateTable("input_transitions")
      .set({ kind: "queued", delivery: "bogus" })
      .execute();
    await expect(repo.history(a.id)).rejects.toThrow(`corrupt input ${a.id}`);
  });
});
