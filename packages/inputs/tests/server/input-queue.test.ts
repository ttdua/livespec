import { afterEach, describe, expect, test } from "bun:test";
import { idOf } from "@livespec/contracts";
import { rm } from "node:fs/promises";
import { dirname } from "node:path";
import { migrateToLatest, openStore, storeMigrations, type OutboxTables } from "@livespec/store";
import { createTestStore } from "@livespec/store/testing";
import { sql, type Kysely } from "kysely";
import type { Input } from "../../src/domain/values.ts";
import { setupInputs } from "../testing.ts";
import {
  inputsMigrations,
  sqliteInputsRepositories,
  type InputsDb,
  type InputsTables,
} from "../../src/store/index.ts";

let current: Awaited<ReturnType<typeof setupInputs>> | undefined;
const setup = async () => (current = await setupInputs());
afterEach(() => current?.dispose());

const must = <T>(r: { ok: true; value: T } | { ok: false; error: { code: string } }): T => {
  if (!r.ok) throw new Error(`unexpected ${r.error.code}`);
  return r.value;
};

const S1 = idOf("session", "s-1");
const raw = (over: Record<string, unknown> = {}) => ({
  projectId: "p-1",
  sessionId: "s-1",
  class: "instruction",
  text: "do it",
  idempotencyKey: "chat:m-1",
  ...over,
});

describe("enqueue", () => {
  test("New Input is queued", async () => {
    const s = await setup();
    const { input, added } = must(await s.queue.enqueue(raw()));
    expect(added).toBe(true);
    expect(input.state).toBe("queued");
    const history = must(await s.queue.history(input.id));
    expect(history.map((t) => [t.kind, t.sessionId])).toEqual([["queued", S1]]);
    expect(s.bus.published).toHaveLength(1);
    expect(s.bus.published[0]).toMatchObject({
      type: "input.queued",
      payload: { inputId: input.id, sessionId: S1 },
    });
  });

  test("Unknown class is refused", async () => {
    const s = await setup();
    const r = await s.queue.enqueue(raw({ class: "shout" }));
    expect(r.ok === false && r.error.code).toBe("invalid-input");
    expect(await sqliteInputsRepositories(s.db).inputs.listBySession(S1, ["queued"])).toEqual([]);
    expect(s.bus.published).toEqual([]);
  });

  test("Invalid key or text is refused", async () => {
    const s = await setup();
    for (const bad of [{ idempotencyKey: "" }, { idempotencyKey: "a\nb" }, { text: "  " }]) {
      const r = await s.queue.enqueue(raw(bad));
      expect(r.ok === false && r.error.code).toBe("invalid-input");
    }
    expect(await sqliteInputsRepositories(s.db).inputs.listBySession(S1, ["queued"])).toEqual([]);
    expect(s.bus.published).toEqual([]);
  });

  test("Repeated key returns the first Input", async () => {
    const s = await setup();
    const first = must(await s.queue.enqueue(raw()));
    const second = must(await s.queue.enqueue(raw({ text: "other", sessionId: "s-2" })));
    expect(second.added).toBe(false);
    expect(second.input.id).toBe(first.input.id);
    expect(second.input.text).toBe("do it");
    expect(second.input.sessionId).toBe(S1);
    expect(s.bus.published).toHaveLength(1);
  });

  test("enqueue for a never-opened session succeeds", async () => {
    const s = await setup();
    expect(must(await s.queue.enqueue(raw({ sessionId: "never" }))).added).toBe(true);
  });

  test("records an inputs.enqueue span with input.id", async () => {
    const s = await setup();
    const { input } = must(await s.queue.enqueue(raw()));
    expect(s.tracer.spans.find((x) => x.name === "inputs.enqueue")?.attributes["input.id"]).toBe(
      input.id,
    );
  });

  test("refusal sets error.code on the span", async () => {
    const s = await setup();
    await s.queue.enqueue(raw({ class: "shout" }));
    expect(s.tracer.spans.find((x) => x.name === "inputs.enqueue")?.attributes["error.code"]).toBe(
      "invalid-input",
    );
  });
});

describe("Writes stored with an Input", () => {
  test("Caller's write commits with the Input", async () => {
    const s = await setup();
    await sql`create table caller_writes (input_id text not null)`.execute(s.db);
    const written = async () =>
      (await sql<{ input_id: string }>`select input_id from caller_writes`.execute(s.db)).rows.map(
        (r) => r.input_id,
      );
    const publishedAtWrite: number[] = [];
    const inUnit = async (trx: Kysely<InputsDb>, input: Input) => {
      publishedAtWrite.push(s.bus.published.length);
      await sql`insert into caller_writes values (${input.id})`.execute(trx);
    };
    const { input } = must(await s.queue.enqueue(raw(), { inUnit }));
    expect(must(await s.queue.enqueue(raw(), { inUnit })).added).toBe(false);
    expect(await written()).toEqual([input.id]);
    expect(publishedAtWrite).toEqual([0]);

    const failing = s.queue.enqueue(raw({ idempotencyKey: "chat:m-2" }), {
      inUnit: async (trx, added) => {
        await inUnit(trx, added);
        throw new Error("scripted write failure");
      },
    });
    await expect(failing).rejects.toThrow("scripted write failure");
    expect((await s.queue.list({ sessionId: S1 })).map((i) => i.id)).toEqual([input.id]);
    expect(await written()).toEqual([input.id]);
    expect(s.bus.published).toHaveLength(1);
  });
});

describe("hasWakingInput", () => {
  test("Waking input is reported", async () => {
    const s = await setup();
    must(await s.queue.enqueue(raw({ class: "notice", idempotencyKey: "k-n" })));
    expect(await s.queue.hasWakingInput(S1)).toBe(false);
    must(await s.queue.enqueue(raw({ class: "signal", idempotencyKey: "k-s" })));
    expect(await s.queue.hasWakingInput(S1)).toBe(true);
  });
});

describe("acknowledge", () => {
  const delivered = async (s: Awaited<ReturnType<typeof setup>>, cls = "instruction") => {
    const { input } = must(await s.queue.enqueue(raw({ class: cls })));
    await sqliteInputsRepositories(s.db).inputs.markDelivered(
      input.id,
      S1,
      "started",
      s.clock.now(),
    );
    return input.id;
  };

  test("Instruction acknowledged after delivery", async () => {
    const s = await setup();
    const id = await delivered(s);
    expect(must(await s.queue.acknowledge(id)).state).toBe("acknowledged");
    expect(must(await s.queue.acknowledge(id)).state).toBe("acknowledged");
    const kinds = must(await s.queue.history(id)).map((t) => t.kind);
    expect(kinds.filter((k) => k === "acknowledged")).toHaveLength(1);
  });

  test("Answer cannot be acknowledged", async () => {
    const s = await setup();
    const r = await s.queue.acknowledge(await delivered(s, "answer"));
    expect(r.ok === false && r.error.code).toBe("not-an-instruction");
  });

  test("Queued instruction cannot be acknowledged", async () => {
    const s = await setup();
    const { input } = must(await s.queue.enqueue(raw()));
    const r = await s.queue.acknowledge(input.id);
    expect(r.ok === false && r.error.code).toBe("not-delivered");
  });

  test("Acknowledging by id stores no line", async () => {
    const s = await setup();
    const id = await delivered(s);
    must(await s.queue.acknowledge(id));
    expect(Object.hasOwn(must(await s.queue.get(id)), "ackLine")).toBe(false);
    const listed = await s.queue.list({ sessionId: S1 });
    expect(listed.some((i) => Object.hasOwn(i, "ackLine"))).toBe(false);
  });

  test("Unknown input cannot be acknowledged", async () => {
    const s = await setup();
    const r = await s.queue.acknowledge(idOf("input", "nope"));
    expect(r.ok === false && r.error.code).toBe("input-not-found");
  });
});

describe("acknowledgeNext", () => {
  const deliverAs = async (s: Awaited<ReturnType<typeof setup>>, cls: string, key: string) => {
    const { input } = must(await s.queue.enqueue(raw({ class: cls, idempotencyKey: key })));
    await sqliteInputsRepositories(s.db).inputs.markDelivered(
      input.id,
      S1,
      "started",
      s.clock.now(),
    );
    return input.id;
  };

  test("Next instruction acknowledged with a line", async () => {
    const s = await setup();
    const answer = await deliverAs(s, "answer", "k-a");
    const first = await deliverAs(s, "instruction", "k-1");
    const second = await deliverAs(s, "instruction", "k-2");
    const events = s.bus.published.length;
    const acked = must(await s.queue.acknowledgeNext(S1, "  on it  "));
    expect(acked).toMatchObject({ id: first, state: "acknowledged", ackLine: "on it" });
    expect(must(await s.queue.get(answer)).state).toBe("delivered");
    expect(must(await s.queue.get(second)).state).toBe("delivered");
    expect(s.bus.published.length).toBe(events + 1);
    expect(s.tracer.spans.some((sp) => sp.name === "inputs.acknowledge")).toBe(true);
  });

  test("Nothing left to acknowledge", async () => {
    const s = await setup();
    await deliverAs(s, "answer", "k-a");
    const r = await s.queue.acknowledgeNext(S1, "ok");
    expect(r.ok === false && r.error.code).toBe("nothing-to-acknowledge");
  });

  test("Limited to key prefixes", async () => {
    const s = await setup();
    const context = await deliverAs(s, "instruction", "change:c1:context");
    const chat = await deliverAs(s, "instruction", "chat:p1:m1:1:c1");
    await sqliteInputsRepositories(s.db).inputs.markRead([context, chat], S1, s.clock.now());
    const only = { keyPrefixes: ["chat:"] };
    expect(must(await s.queue.acknowledgeNext(S1, "on it", only)).id).toBe(chat);
    expect(must(await s.queue.get(context)).state).toBe("read");
    const again = await s.queue.acknowledgeNext(S1, "checking", only);
    expect(again.ok === false && again.error.code).toBe("nothing-to-acknowledge");
  });

  test.each(["  ", "x".repeat(201), "a\nb", "a\rb"])(
    "Invalid acknowledgement line %j",
    async (line) => {
      const s = await setup();
      const id = await deliverAs(s, "instruction", "k-1");
      const r = await s.queue.acknowledgeNext(S1, line);
      expect(r.ok === false && r.error.code).toBe("invalid-input");
      expect(must(await s.queue.get(id)).state).toBe("delivered");
    },
  );

  describe("Line survives a restart", () => {
    let dir: string | undefined;
    afterEach(async () => {
      if (dir !== undefined) await rm(dir, { recursive: true, force: true });
      dir = undefined;
    });

    test("Line survives a restart", async () => {
      const store = await createTestStore<OutboxTables & InputsTables>({
        modules: [inputsMigrations],
      });
      dir = dirname(store.path);
      const before = await setupInputs({ db: store.db });
      const id = await deliverAs(before, "instruction", "k-1");
      must(await before.queue.acknowledgeNext(S1, "done"));
      await store.db.destroy();

      const db: Kysely<OutboxTables & InputsTables> = openStore(store.path);
      await migrateToLatest(db, [storeMigrations, inputsMigrations]);
      try {
        const after = await setupInputs({ db });
        expect(must(await after.queue.get(id)).ackLine).toBe("done");
      } finally {
        await db.destroy();
      }
    });
  });
});
