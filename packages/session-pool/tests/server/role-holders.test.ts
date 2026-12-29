import { afterEach, describe, expect, test } from "bun:test";
import { idOf, type SessionId } from "@livespec/contracts";
import type { OutboxTables } from "@livespec/store";
import { createTestStore } from "@livespec/store/testing";
import { createRoleHolders } from "../../src/server/role-holders.ts";
import {
  sessionsMigrations,
  sqliteSessionRepository,
  type SessionsTables,
} from "../../src/store/index.ts";
import type { NewSession } from "../../src/store/records.ts";
import { createBed, PROJECT, type Bed } from "../testing/index.ts";
import { CHANGE, mainRequest, SHAPING } from "../testing/support.ts";

const beds: Bed[] = [];
afterEach(async () => {
  for (const b of beds.splice(0).toReversed()) {
    await b.pool.dispose();
    await b.dispose();
  }
});

const CREATED = new Date("2026-12-15T10:00:00Z");
const subject = { kind: "change", id: CHANGE } as const;

function session(id: string, over: Partial<NewSession> = {}): NewSession {
  return {
    id: idOf("session", id),
    projectId: PROJECT,
    subject,
    role: "main",
    generation: null,
    taskId: "change:change-1",
    cwd: "/work",
    work: { kind: "scout" },
    phaseKind: null,
    pack: null,
    priority: "normal",
    paused: false,
    createdAt: CREATED,
    ...over,
  };
}

async function newBed(sqlite: boolean): Promise<Bed> {
  const bed = await createBed({ sqlite, originSet: false });
  beds.push(bed);
  return bed;
}

/** Which of the listed sessions say they hold their role. */
async function currentOf(bed: Bed): Promise<readonly SessionId[]> {
  const listed = await bed.pool.listSessions({ changeId: CHANGE });
  return listed.filter((s) => s.current).map((s) => s.id);
}

for (const sqlite of [true, false]) {
  describe(`Role holder: ${sqlite ? "SQLite" : "in memory"}`, () => {
    test("Ended session holds until it is replaced", async () => {
      const bed = await newBed(sqlite);
      const { session: first } = await bed.repo.insert(session("s-1"));
      await bed.repo.setState(first.id, "failed", { endReason: "failed" });
      const holders = createRoleHolders(bed.repo);
      expect((await holders.of(first.id))?.id).toBe(first.id);
      expect((await holders.ofSubject(subject))?.id).toBe(first.id);
      expect((await bed.pool.session(first.id))?.current).toBe(true);
    });

    test("Other tasks are other roles", async () => {
      const bed = await newBed(sqlite);
      const shaping = { kind: "shaping", id: SHAPING } as const;
      const scout = { subject: shaping, role: "scout" } as const;
      const a = await bed.repo.insert(session("s-1", { ...scout, taskId: "task-a" }));
      const b = await bed.repo.insert(session("s-2", { ...scout, taskId: "task-b" }));
      const holders = createRoleHolders(bed.repo);
      expect((await holders.of(a.session.id))?.id).toBe(a.session.id);
      expect((await holders.of(b.session.id))?.id).toBe(b.session.id);
      expect(await holders.ofSubject(shaping)).toBeUndefined();
      const listed = await bed.pool.listSessions({ shapingId: SHAPING });
      expect(listed.map((s) => s.current)).toEqual([true, true]);
    });

    test("Follower with another task", async () => {
      const bed = await newBed(sqlite);
      const role = "implementer" as const;
      const { session: first } = await bed.repo.insert(session("s-1", { role, taskId: "task-a" }));
      const { session: next } = await bed.repo.insert(
        session("s-2", { role, taskId: "task-b", roleKey: first.roleKey }),
      );
      const holders = createRoleHolders(bed.repo);
      expect((await holders.of(first.id))?.id).toBe(next.id);
      expect(await currentOf(bed)).toEqual([next.id]);
    });

    test("Sessions stored at the same instant", async () => {
      const bed = await newBed(sqlite);
      const { session: first } = await bed.repo.insert(session("s-b"));
      const { session: next } = await bed.repo.insert(session("s-a"));
      const holders = createRoleHolders(bed.repo);
      expect((await holders.of(first.id))?.id).toBe(next.id);
      expect((await holders.ofSubject(subject))?.id).toBe(next.id);
    });

    test("an unknown session and a subject without a session have no holder", async () => {
      const bed = await newBed(sqlite);
      const holders = createRoleHolders(bed.repo);
      expect(await holders.of(idOf("session", "nope"))).toBeUndefined();
      expect(await holders.ofSubject(subject)).toBeUndefined();
    });
  });

  describe(`Role holder reads: ${sqlite ? "SQLite" : "in memory"}`, () => {
    test("Successor holds the role", async () => {
      const bed = await newBed(sqlite);
      const opened = await bed.pool.open(mainRequest());
      if (!opened.ok) throw new Error(opened.error.code);
      const replaced = await bed.pool.replace(opened.value, 2);
      if (!replaced.ok) throw new Error(replaced.error.code);
      const holders = createRoleHolders(bed.repo);
      expect((await holders.of(opened.value))?.id).toBe(replaced.value);
      expect((await holders.of(replaced.value))?.id).toBe(replaced.value);
      expect((await holders.ofSubject(subject))?.id).toBe(replaced.value);
      expect(await currentOf(bed)).toEqual([replaced.value]);
      expect((await bed.pool.session(opened.value))?.current).toBe(false);
      expect((await bed.pool.session(replaced.value))?.current).toBe(true);
    });
  });
}

test("the holder is readable inside a caller's transaction", async () => {
  const store = await createTestStore<OutboxTables & SessionsTables>({
    modules: [sessionsMigrations],
  });
  try {
    const { session: first } = await sqliteSessionRepository(store.db).insert(session("s-1"));
    const held = await store.db.transaction().execute(async (trx) => {
      const repo = sqliteSessionRepository(trx);
      await repo.insert(session("s-2"));
      return createRoleHolders(repo).of(first.id);
    });
    expect(held?.id).toBe(idOf("session", "s-2"));
  } finally {
    await store.dispose();
  }
});
