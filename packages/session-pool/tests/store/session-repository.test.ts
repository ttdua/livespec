import { expect, test } from "bun:test";
import { idOf } from "@livespec/contracts";
import type { OutboxTables } from "@livespec/store";
import { createTestStore } from "@livespec/store/testing";
import { describeSessionRepositoryContract } from "../testing/index.ts";
import { sessionsMigrations } from "../../src/store/migrations.ts";
import { sqliteSessionRepository } from "../../src/store/session-repository.ts";
import type { SessionsTables } from "../../src/store/schema.ts";

describeSessionRepositoryContract("SQLite", async () => {
  const store = await createTestStore<OutboxTables & SessionsTables>({
    modules: [sessionsMigrations],
  });
  return { repo: sqliteSessionRepository(store.db), dispose: () => store.dispose() };
});

test("A stored brief that is not a WorkBrief fails parsing", async () => {
  const store = await createTestStore<OutboxTables & SessionsTables>({
    modules: [sessionsMigrations],
  });
  try {
    const repo = sqliteSessionRepository(store.db);
    const { session } = await repo.insert({
      id: idOf("session", "s1"),
      projectId: idOf("project", "p1"),
      subject: { kind: "change", id: idOf("change", "c1") },
      role: "scout",
      generation: null,
      taskId: "t",
      cwd: "/w",
      work: { kind: "scout" },
      phaseKind: null,
      pack: null,
      priority: "normal",
      paused: false,
      createdAt: new Date(0),
    });
    await store.db
      .updateTable("sessions")
      .set({ brief: JSON.stringify({ kind: "nope" }) })
      .where("id", "=", session.id)
      .execute();
    await expect(repo.find(session.id)).rejects.toThrow(/brief/);
  } finally {
    await store.dispose();
  }
});

test("A stored brief with an unknown key reads back without it", async () => {
  const store = await createTestStore<OutboxTables & SessionsTables>({
    modules: [sessionsMigrations],
  });
  try {
    const repo = sqliteSessionRepository(store.db);
    const { session } = await repo.insert({
      id: idOf("session", "s2"),
      projectId: idOf("project", "p1"),
      subject: { kind: "change", id: idOf("change", "c1") },
      role: "scout",
      generation: null,
      taskId: "t",
      cwd: "/w",
      work: { kind: "scout" },
      phaseKind: null,
      pack: null,
      priority: "normal",
      paused: false,
      createdAt: new Date(0),
    });
    await store.db
      .updateTable("sessions")
      .set({ brief: JSON.stringify({ kind: "scout", question: "Q", future: 1 }) })
      .where("id", "=", session.id)
      .execute();
    const found = await repo.find(session.id);
    expect(found?.brief).toEqual({ kind: "scout", question: "Q" });
  } finally {
    await store.dispose();
  }
});

test("A stored brief with a wrong field type fails parsing", async () => {
  const store = await createTestStore<OutboxTables & SessionsTables>({
    modules: [sessionsMigrations],
  });
  try {
    const repo = sqliteSessionRepository(store.db);
    const { session } = await repo.insert({
      id: idOf("session", "s3"),
      projectId: idOf("project", "p1"),
      subject: { kind: "change", id: idOf("change", "c1") },
      role: "scout",
      generation: null,
      taskId: "t",
      cwd: "/w",
      work: { kind: "scout" },
      phaseKind: null,
      pack: null,
      priority: "normal",
      paused: false,
      createdAt: new Date(0),
    });
    await store.db
      .updateTable("sessions")
      .set({ brief: JSON.stringify({ kind: "scout", question: 1 }) })
      .where("id", "=", session.id)
      .execute();
    await expect(repo.find(session.id)).rejects.toThrow(/brief/);
  } finally {
    await store.dispose();
  }
});
