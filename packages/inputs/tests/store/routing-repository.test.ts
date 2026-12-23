import { afterEach, beforeEach, expect, test } from "bun:test";
import { idOf } from "@livespec/contracts";
import type { OutboxTables } from "@livespec/store";
import { createTestStore } from "@livespec/store/testing";
import { defined } from "../delivery-fixtures.ts";
import { currentRouting } from "../../src/domain/routing.ts";
import { sqliteInputsRepositories } from "../../src/store/index.ts";
import { inputsMigrations } from "../../src/store/migrations.ts";
import type { InputsTables } from "../../src/store/schema.ts";

type Db = OutboxTables & InputsTables;
let store: Awaited<ReturnType<typeof createTestStore<Db>>>;
let repo: ReturnType<typeof sqliteInputsRepositories>["routing"];

beforeEach(async () => {
  store = await createTestStore<Db>({ modules: [inputsMigrations] });
  repo = sqliteInputsRepositories(store.db).routing;
});
afterEach(() => store.dispose());

const P = idOf("project", "p1");
const C = idOf("change", "c1");
const I = idOf("input", "i1");

const base = {
  projectId: P,
  messageId: "m1",
  routing: { decision: "reply" } as const,
  reason: "because",
  evidence: ["quote one", "quote two"],
  at: new Date(5000),
};

test("insert then find round-trips evidence and time", async () => {
  expect(await repo.insert(base)).toBe(true);
  const found = await repo.find(P, "m1");
  expect(found).toEqual({ ...base, redirects: [], current: { decision: "reply" } });
});

test("second insert for the same key returns false and keeps the first", async () => {
  await repo.insert(base);
  expect(await repo.insert({ ...base, reason: "other" })).toBe(false);
  expect((await repo.find(P, "m1"))?.reason).toBe("because");
});

test("find returns undefined for a missing record", async () => {
  expect(await repo.find(P, "nope")).toBeUndefined();
});

test("appendRedirect on a missing record returns false", async () => {
  expect(await repo.appendRedirect(P, "nope", { decision: "command" }, new Date(1))).toBe(false);
});

test("redirects come back in seq order and current is the last", async () => {
  await repo.insert(base);
  expect(await repo.appendRedirect(P, "m1", { decision: "command" }, new Date(6000))).toBe(true);
  expect(
    await repo.appendRedirect(
      P,
      "m1",
      { decision: "attach", changeId: C, inputId: I },
      new Date(7000),
    ),
  ).toBe(true);
  const found = await repo.find(P, "m1");
  expect(found?.redirects).toEqual([
    { decision: "command", at: new Date(6000) },
    { decision: "attach", changeId: C, inputId: I, at: new Date(7000) },
  ]);
  expect(found?.routing).toEqual({ decision: "reply" });
  expect(found?.current).toEqual(currentRouting(defined(found)));
  expect(found?.current).toEqual({ decision: "attach", changeId: C, inputId: I });
});

test("findMany returns records with redirects, keyed by message id", async () => {
  const other = idOf("project", "p2");
  await repo.insert({ ...base, messageId: "m1" });
  await repo.insert({ ...base, messageId: "m2" });
  await repo.insert({ ...base, messageId: "m3" });
  await repo.insert({ ...base, projectId: other, messageId: "m4" });
  await repo.appendRedirect(P, "m2", { decision: "command" }, new Date(6000));
  await repo.appendRedirect(P, "m2", { decision: "shape" }, new Date(7000));
  const found = await repo.findMany(P, ["m1", "m2", "m3", "absent", "m4"]);
  expect([...found.keys()].toSorted()).toEqual(["m1", "m2", "m3"]);
  for (const m of ["m1", "m2", "m3"]) expect(found.get(m)).toEqual(await repo.find(P, m));
  expect(found.get("m2")?.redirects).toHaveLength(2);
});

test("findMany with no ids returns an empty map", async () => {
  expect((await repo.findMany(P, [])).size).toBe(0);
});

test("a stored unknown decision throws naming the record", async () => {
  await repo.insert({
    projectId: P,
    messageId: "m1",
    routing: { decision: "reply" },
    reason: "r",
    evidence: ["q"],
    at: new Date(1),
  });
  await store.db.updateTable("routing_records").set({ decision: "bogus" }).execute();
  await expect(repo.find(P, "m1")).rejects.toThrow(`corrupt routing ${P}/m1`);
});

test("stored evidence that is not a string list throws naming the record", async () => {
  await repo.insert({
    projectId: P,
    messageId: "m1",
    routing: { decision: "reply" },
    reason: "r",
    evidence: ["q"],
    at: new Date(1),
  });
  for (const evidence of ["not json", '{"a":1}', "[1]"]) {
    await store.db.updateTable("routing_records").set({ evidence }).execute();
    await expect(repo.find(P, "m1")).rejects.toThrow(`corrupt routing ${P}/m1`);
  }
});

test("issues round-trip on a record and a redirect through find and findMany", async () => {
  await repo.insert({ ...base, routing: { decision: "reply", issues: [12, 9] } });
  await repo.appendRedirect(P, "m1", { decision: "shape", issues: [] }, new Date(6000));
  for (const found of [await repo.find(P, "m1"), (await repo.findMany(P, ["m1"])).get("m1")]) {
    expect(found?.routing).toEqual({ decision: "reply", issues: [12, 9] });
    expect(found?.redirects).toEqual([{ decision: "shape", issues: [], at: new Date(6000) }]);
    expect(found?.current).toEqual({ decision: "shape", issues: [] });
  }
});

test("links are added once and removed", async () => {
  const links = [
    { changeId: C, issue: 12 },
    { changeId: C, issue: 9 },
  ];
  expect(await repo.addLinks(P, "m1", links)).toEqual(links);
  expect(await repo.addLinks(P, "m1", links)).toEqual([]);
  expect(await repo.removeLinks(P, "m1", [{ changeId: C, issue: 12 }])).toEqual([
    { changeId: C, issue: 12 },
  ]);
  expect(await repo.removeLinks(P, "m1", [{ changeId: C, issue: 12 }])).toEqual([]);
  expect(await repo.changeIssues(P)).toEqual(new Map([[C, [9]]]));
});

test("a kept link is not removed", async () => {
  const link = { changeId: C, issue: 12 };
  await repo.addLinks(P, "m1", [link]);
  await repo.keepLinks(P, "m1", [link]);
  expect(await repo.removeLinks(P, "m1", [link])).toEqual([]);
  expect(await repo.changeIssues(P)).toEqual(new Map([[C, [12]]]));
});

test("changeIssues merges messages, distinct and ascending, for one project", async () => {
  const other = idOf("change", "c2");
  await repo.addLinks(P, "m1", [{ changeId: C, issue: 12 }]);
  await repo.addLinks(P, "m2", [
    { changeId: C, issue: 9 },
    { changeId: C, issue: 12 },
  ]);
  await repo.addLinks(idOf("project", "p2"), "m3", [{ changeId: other, issue: 5 }]);
  expect(await repo.changeIssues(P)).toEqual(new Map([[C, [9, 12]]]));
});
