import { afterEach, describe, expect, test } from "bun:test";
import { rm } from "node:fs/promises";
import { dirname } from "node:path";
import { migrateToLatest, openStore, type OutboxTables, storeMigrations } from "@livespec/store";
import { createTestStore } from "@livespec/store/testing";
import type { Kysely } from "kysely";
import { inputsMigrations, type InputsTables } from "../../src/store/index.ts";
import { gatedPort, openSession, setupInputs } from "../testing.ts";
import { enqueue, kindsOf, must, received, stateOf, testbeds } from "../delivery-fixtures.ts";
import { createInputDelivery } from "../../src/server/input-delivery.ts";

const setup = testbeds();

describe("transfer", () => {
  test("Unread Inputs reach the replacement session", async () => {
    const t = await setup();
    const s1 = await t.openSession("s-1");
    const s2 = await t.openSession("s-2");
    t.delivery.watch(s1);
    const read = await enqueue(t, s1, "answer");
    must(await t.delivery.deliver(s1, { wake: true })); // read at turn start
    const delivered = await enqueue(t, s1, "signal");
    must(await t.delivery.deliver(s1, { wake: true })); // steered, unread
    const queued = await enqueue(t, s1, "notice");
    await t.delivery.settled(s1);
    expect([await stateOf(t, read), await stateOf(t, delivered)]).toEqual(["read", "delivered"]);

    expect(must(await t.delivery.transfer(s1, s2))).toEqual([delivered, queued]);
    must(await t.delivery.deliver(s2, { wake: true }));

    expect(received(t, s2)).toEqual([delivered, queued]);
    expect(must(await t.queue.get(read)).sessionId).toBe(s1);
    expect(await kindsOf(t, delivered)).toEqual([
      "queued",
      "delivered",
      "transferred",
      "delivered",
    ]);
  });

  test("Transferred Inputs keep enqueue order", async () => {
    const t = await setup();
    const s1 = await t.openSession("s-1");
    const s2 = await t.openSession("s-2");
    const a = await enqueue(t, s1, "answer");
    const b = await enqueue(t, s2, "answer");
    const c = await enqueue(t, s1, "answer");
    must(await t.delivery.transfer(s1, s2));
    must(await t.delivery.deliver(s2, { wake: true }));
    expect(received(t, s2)).toEqual([a, b, c]);
  });

  test("Transfer onto the same session is refused", async () => {
    const t = await setup();
    const s1 = await t.openSession("s-1");
    const a = await enqueue(t, s1, "answer");
    const r = await t.delivery.transfer(s1, s1);
    expect(r.ok === false && r.error.code).toBe("same-session");
    expect(await kindsOf(t, a)).toEqual(["queued"]);
  });

  test("Named Inputs stay", async () => {
    const t = await setup();
    const s1 = await t.openSession("s-1");
    const s2 = await t.openSession("s-2");
    const a = await enqueue(t, s1, "answer");
    const b = await enqueue(t, s1, "answer");

    expect(must(await t.delivery.transfer(s1, s2, { keep: (i) => i.id === a }))).toEqual([b]);

    expect(must(await t.queue.get(a))).toMatchObject({ sessionId: s1, state: "queued" });
    expect(await kindsOf(t, a)).toEqual(["queued"]);
    expect(must(await t.queue.get(b))).toMatchObject({ sessionId: s2, state: "queued" });
  });

  test("Failing write moves nothing", async () => {
    const t = await setup();
    const s1 = await t.openSession("s-1", "running");
    const s2 = await t.openSession("s-2");
    const a = await enqueue(t, s1, "answer");
    must(await t.delivery.deliver(s1, { wake: true })); // steered, unread
    const b = await enqueue(t, s1, "signal");
    const published = t.bus.published.length;

    const transferring = t.delivery.transfer(s1, s2, {
      inUnit: async () => {
        throw new Error("scripted write failure");
      },
    });
    await expect(Promise.resolve(transferring)).rejects.toThrow("scripted write failure");

    expect(must(await t.queue.get(a))).toMatchObject({ sessionId: s1, state: "delivered" });
    expect(must(await t.queue.get(b))).toMatchObject({ sessionId: s1, state: "queued" });
    expect(await kindsOf(t, a)).toEqual(["queued", "delivered"]);
    expect(await kindsOf(t, b)).toEqual(["queued"]);
    expect(t.bus.published).toHaveLength(published);
  });

  test("A carried write sees the moved Inputs before any event is published", async () => {
    const t = await setup();
    const s1 = await t.openSession("s-1");
    const s2 = await t.openSession("s-2");
    const a = await enqueue(t, s1, "answer");
    const b = await enqueue(t, s1, "signal");
    const published = t.bus.published.length;
    const seen: unknown[] = [];

    must(
      await t.delivery.transfer(s1, s2, {
        keep: (i) => i.id === a,
        inUnit: async (trx, moved) => {
          const rows = await trx
            .selectFrom("inputs")
            .select("id")
            .where("session_id", "=", s2)
            .execute();
          seen.push(
            moved,
            rows.map((r) => r.id),
            t.bus.published.length,
          );
        },
      }),
    );

    expect(seen).toEqual([[b], [b], published]);
    expect(t.bus.published.length).toBe(published + 1);
  });

  test("transfer records an inputs.transfer span", async () => {
    const t = await setup();
    const s1 = await t.openSession("s-1");
    await t.delivery.transfer(s1, s1);
    const span = t.tracer.spans.find((x) => x.name === "inputs.transfer");
    expect(span?.attributes).toMatchObject({ "session.id": s1, "error.code": "same-session" });
  });

  describe("Restart keeps the queue", () => {
    let dir: string | undefined;
    afterEach(async () => {
      if (dir !== undefined) await rm(dir, { recursive: true, force: true });
      dir = undefined;
    });

    test("Restart keeps the queue", async () => {
      const store = await createTestStore<OutboxTables & InputsTables>({
        modules: [inputsMigrations],
      });
      dir = dirname(store.path);
      const before = await setupInputs({ db: store.db });
      const s1 = await before.openSession("s-1", "running");
      const first = await enqueue(before, s1, "answer");
      must(await before.delivery.deliver(s1, { wake: true })); // delivered, unread
      const second = await enqueue(before, s1, "signal");
      await store.db.destroy();

      const db: Kysely<OutboxTables & InputsTables> = openStore(store.path);
      await migrateToLatest(db, [storeMigrations, inputsMigrations]);
      const after = await setupInputs({ db });
      try {
        const s2 = await openSession(after.port, "s-2"); // a fresh fake owned by the new services
        expect(must(await after.delivery.transfer(s1, s2))).toEqual([first, second]);
        must(await after.delivery.deliver(s2, { wake: true }));
        expect(received(after, s2)).toEqual([first, second]);
        expect(after.port.delivered(s2)).toHaveLength(2);
      } finally {
        await db.destroy();
      }
    });
  });

  test("transfer waits for a running delivery", async () => {
    const t = await setup();
    const s1 = await t.openSession("s-1", "running");
    const s2 = await t.openSession("s-2", "running");
    const ids = [await enqueue(t, s1, "answer"), await enqueue(t, s1, "signal")];
    const gate = gatedPort(t.port);
    const delivery = createInputDelivery({ ...t.deps, port: gate.port });
    const delivering = delivery.deliver(s1, { wake: true });
    const transferring = delivery.transfer(s1, s2);
    gate.release();
    must(await delivering);
    expect(received(t, s1)).toEqual(ids);
    expect(must(await transferring)).toEqual(ids);
    must(await delivery.deliver(s2, { wake: true }));
    expect(received(t, s2)).toEqual(ids);
  });
});
