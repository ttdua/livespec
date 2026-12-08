import { expect, test } from "bun:test";
import { createFixtureSource } from "../../../apps/web/src/lib/features/dev-fixture/server/fixture-source.ts";

test("load gives groups in order and empty work", async () => {
  const item = await createFixtureSource().load("a");
  expect(item?.title).toBe("Fixture a");
  expect(Object.keys(item?.related ?? {})).toEqual(["spec", "work", "origin"]);
  expect(item?.related.spec?.map((r) => r.ref)).toEqual([{ kind: "fixture", id: "a-spec" }]);
  expect(item?.related.work).toEqual([]);
  expect(item?.related.origin?.map((r) => r.ref.id)).toEqual(["a-origin"]);
  expect(item?.body).toEqual({ paragraphs: 60 });
});

test("bump changes the version and calls watchers", async () => {
  const source = createFixtureSource();
  const before = (await source.load("a"))?.version;
  let calls = 0;
  source.watch("a", () => calls++);
  source.bump("a");
  expect((await source.load("a"))?.version).not.toBe(before);
  expect(calls).toBe(1);
});

test("remove gives null and calls watchers; reset restores", async () => {
  const source = createFixtureSource();
  let calls = 0;
  source.watch("a", () => calls++);
  source.remove("a");
  expect(await source.load("a")).toBeNull();
  expect(calls).toBe(1);
  source.reset();
  expect(await source.load("a")).not.toBeNull();
});

test("unsubscribe stops calls and watchers drops", () => {
  const source = createFixtureSource();
  let calls = 0;
  const off = source.watch("a", () => calls++);
  source.watch("b", () => {});
  expect(source.watchers()).toBe(2);
  off();
  expect(source.watchers()).toBe(1);
  source.bump("a");
  expect(calls).toBe(0);
});
