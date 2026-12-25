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

test("setRelated gives that many work rows; reset restores the default", async () => {
  const source = createFixtureSource();
  source.setRelated("a", 20);
  const item = await source.load("a");
  expect(item?.related.work).toHaveLength(20);
  expect(item?.related.work?.[0]?.ref).toEqual({ kind: "fixture", id: "a-rel1" });
  expect(item?.related.work?.[19]?.ref.id).toBe("a-rel20");
  expect(item?.related.spec).toHaveLength(1);
  expect((await source.load("b"))?.related.work).toEqual([]);
  source.reset();
  expect((await source.load("a"))?.related.work).toEqual([]);
});

test("loads counts load calls and resets", async () => {
  const source = createFixtureSource();
  expect(source.loads()).toBe(0);
  await source.load("a");
  await source.load("b");
  expect(source.loads()).toBe(2);
  source.reset();
  expect(source.loads()).toBe(0);
});

test("a cost target appears in the body and on the work rows; reset clears it", async () => {
  const source = createFixtureSource();
  const target = { projectId: "p", changeId: "c" };
  source.setCostTarget("cost-c", target);
  source.setCostTarget("rc-rel2", target);
  source.setRelated("rc", 3);
  expect((await source.load("cost-c"))?.body).toMatchObject({ cost: target });
  expect((await source.load("rc"))?.body).toMatchObject({
    workCosts: [{ id: "rc-rel2", ...target }],
  });
  source.reset();
  expect((await source.load("cost-c"))?.body).toEqual({ paragraphs: 60 });
});

test("bumpPanel changes only the panel part and calls watchers; reset drops it", async () => {
  const source = createFixtureSource();
  let calls = 0;
  source.watch("a", () => calls++);
  source.bumpPanel("a");
  expect((await source.load("a"))?.version).toBe("0#1");
  expect(source.current("a")).toBe("0#1");
  source.bumpPanel("a");
  source.bump("a");
  expect((await source.load("a"))?.version).toBe("1#2");
  expect(calls).toBe(3);
  source.reset();
  expect(source.current("a")).toBe("0");
});
