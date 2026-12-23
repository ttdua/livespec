import { afterAll, expect, test } from "bun:test";
import { idOf } from "@livespec/contracts";
import { createTestStore, type TestStore } from "@livespec/store/testing";
import type { OutboxTables } from "@livespec/store";
import { verifyMigrations } from "../../src/verify/migrations.ts";
import { createRunRepository } from "../../src/verify/run-repository.ts";
import type { VerifyTables } from "../../src/verify/schema.ts";
import type { VerifyRun } from "../../src/verify/types.ts";

type DB = OutboxTables & VerifyTables;
const stores: TestStore<DB>[] = [];
afterAll(() => Promise.all(stores.map((s) => s.dispose())));

async function setup() {
  const store = await createTestStore<DB>({ modules: [verifyMigrations] });
  stores.push(store);
  return createRunRepository(store.db);
}

const REF = { root: "/p", owner: "acme", repo: "app", change: "add-login" };
function run(id: string, over: Partial<VerifyRun> = {}): VerifyRun {
  return {
    id: idOf("verify-run", id),
    projectId: idOf("project", "p1"),
    changeId: idOf("change", "c1"),
    targetKind: "change",
    target: { kind: "change", ref: REF },
    command: "bun test",
    timeoutMs: 1000,
    state: "running",
    outputTail: "",
    startedAt: new Date(1000),
    ...over,
  };
}
const base = (id: string, over: Partial<VerifyRun> = {}) =>
  run(id, {
    targetKind: "base",
    target: { kind: "base", ref: REF, unit: "form", base: "main" },
    unitId: idOf("unit", "form"),
    baseSha: "abc",
    ...over,
  });

test("insert then get round-trips every column", async () => {
  const repo = await setup();
  const r = run("r1", {
    unitId: idOf("unit", "form"),
    sessionId: idOf("session", "s1"),
    baseSha: "abc",
  });
  await repo.insert(r);
  expect(await repo.get(r.id)).toEqual(r);
  expect(await repo.get(idOf("verify-run", "nope"))).toBeUndefined();
});

test("finish sets the outcome fields", async () => {
  const repo = await setup();
  await repo.insert(run("r1"));
  await repo.finish(idOf("verify-run", "r1"), {
    outcome: "red",
    exitCode: 3,
    signal: null,
    durationMs: 12,
    outputTail: "boom",
    finishedAt: new Date(2000),
  });
  expect(await repo.get(idOf("verify-run", "r1"))).toMatchObject({
    state: "finished",
    outcome: "red",
    exitCode: 3,
    signal: null,
    durationMs: 12,
    outputTail: "boom",
    finishedAt: new Date(2000),
  });
  await repo.insert(run("r2"));
  await repo.finish(idOf("verify-run", "r2"), {
    outcome: "cannot-run",
    reason: "timeout",
    durationMs: 5,
    outputTail: "",
    finishedAt: new Date(2000),
  });
  expect(await repo.get(idOf("verify-run", "r2"))).toMatchObject({
    outcome: "cannot-run",
    reason: "timeout",
  });
});

test("listByChange orders by start then id and excludes other changes", async () => {
  const repo = await setup();
  await repo.insert(run("b", { startedAt: new Date(5) }));
  await repo.insert(run("a", { startedAt: new Date(5) }));
  await repo.insert(run("z", { startedAt: new Date(1) }));
  await repo.insert(run("o", { changeId: idOf("change", "c2") }));
  const ids = (await repo.listByChange(idOf("change", "c1"))).map((r) => r.id);
  expect(ids.map(String)).toEqual(["z", "a", "b"]);
});

test("findMemo returns the newest green or red row and ignores cannot-run", async () => {
  const repo = await setup();
  const done = (id: string, at: number, outcome: "green" | "red" | "cannot-run") =>
    repo.finish(idOf("verify-run", id), {
      outcome,
      ...(outcome === "cannot-run"
        ? { reason: "timeout" as const }
        : { exitCode: outcome === "green" ? 0 : 1, signal: null }),
      durationMs: 1,
      outputTail: "",
      finishedAt: new Date(at),
    });
  await repo.insert(base("m1", { startedAt: new Date(1) }));
  await done("m1", 2, "red");
  await repo.insert(base("m2", { startedAt: new Date(3) }));
  await done("m2", 4, "cannot-run");
  const key = [idOf("project", "p1"), idOf("change", "c1"), "form", "abc", "bun test"] as const;
  expect(String((await repo.findMemo(...key))?.id)).toBe("m1");
  await repo.insert(base("m3", { startedAt: new Date(5) }));
  await done("m3", 6, "green");
  expect(String((await repo.findMemo(...key))?.id)).toBe("m3");
  expect(await repo.findMemo(key[0], key[1], undefined, "abc", "bun test")).toBeUndefined();
  expect(await repo.findMemo(key[0], key[1], "form", "def", "bun test")).toBeUndefined();
});

test("listRunning returns only running rows", async () => {
  const repo = await setup();
  await repo.insert(run("r1"));
  await repo.insert(run("r2"));
  await repo.finish(idOf("verify-run", "r2"), {
    outcome: "green",
    exitCode: 0,
    signal: null,
    durationMs: 1,
    outputTail: "",
    finishedAt: new Date(9),
  });
  expect((await repo.listRunning()).map((r) => String(r.id))).toEqual(["r1"]);
});

const CORRUPT_TARGETS = {
  "disagrees with its kind":
    '{"kind":"unit","ref":{"root":"/p","owner":"acme","repo":"app","change":"add-login","unit":"form"}}',
  "misses a ref field": '{"kind":"change","ref":{"root":"/p","owner":"acme","repo":"app"}}',
  "is not JSON": "not json",
};

for (const [defect, target] of Object.entries(CORRUPT_TARGETS)) {
  test(`a stored target that ${defect} makes the read throw naming the run`, async () => {
    const store = await createTestStore<DB>({ modules: [verifyMigrations] });
    stores.push(store);
    const repo = createRunRepository(store.db);
    await repo.insert(run("r1"));
    await store.db.updateTable("verify_runs").set({ target }).execute();
    await expect(repo.get(idOf("verify-run", "r1"))).rejects.toThrow(/corrupt verify_runs r1/);
  });
}
