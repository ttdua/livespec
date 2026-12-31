import { afterEach, describe, expect, test } from "bun:test";
import { idOf } from "@livespec/contracts";
import { transact } from "@livespec/store";
import { P1, must, setupShapings, type Harness } from "../server/test-support.ts";
import type { FakeUnit } from "./ports.ts";

let h: Harness | undefined;
afterEach(async () => {
  await h?.dispose();
  h = undefined;
});

const shapingId = idOf("shaping", "s-1");
const req = (key = "shaping:s-1:1:0", base = "rate-limit") => ({
  projectId: P1,
  base,
  priority: "normal" as const,
  dependsOn: [],
  shapingId,
  context: { summary: "s", references: [], notes: [] },
  key,
});
const reviewReq = (key = "shaping:s-1:review:1") => ({
  projectId: P1,
  shapingId,
  version: 2,
  round: 1,
  content: { ask: "Approve?", whyNow: "Round 1", briefing: ["Decision: d"] },
  key,
});

describe("fakes", () => {
  test("change creator fake is idempotent per key", async () => {
    h = await setupShapings();
    const harness = h;
    const { value } = await transact(harness.store.db, harness.deps.clock, async (u: FakeUnit) => {
      const a = await harness.changes.create(u, req());
      const b = await harness.changes.create(u, req());
      return [a, b];
    });
    expect(value[0]).toEqual(value[1]);
    expect(await harness.changes.changes(harness.store.db)).toHaveLength(1);
  });

  test("the change creator fake keeps the notes of the context package", async () => {
    h = await setupShapings();
    const harness = h;
    const context = { summary: "s", references: [], notes: ["Keep the header"] };
    await transact(harness.store.db, harness.deps.clock, async (u: FakeUnit) =>
      harness.changes.create(u, { ...req(), context }),
    );
    expect(await harness.changes.changes(harness.store.db)).toMatchObject([{ context }]);
  });

  test("the change creator allocates -2 names per project", async () => {
    h = await setupShapings();
    const harness = h;
    const { value } = await transact(harness.store.db, harness.deps.clock, async (u: FakeUnit) => [
      await harness.changes.create(u, req("k1")),
      await harness.changes.create(u, req("k2")),
    ]);
    expect(value.map((r) => r.ok && r.value.name)).toEqual(["rate-limit", "rate-limit-2"]);
  });

  test("refuseOn refuses the nth creation of a unit", async () => {
    h = await setupShapings();
    const harness = h;
    harness.changes.refuseOn(1, "invalid-change");
    const { value } = await transact(harness.store.db, harness.deps.clock, async (u: FakeUnit) => [
      await harness.changes.create(u, req("k1")),
      await harness.changes.create(u, req("k2", "other")),
    ]);
    expect(value[0]?.ok).toBe(true);
    expect(value[1]?.ok === false && value[1].error.code).toBe("invalid-change");
  });

  test("reviews fake is idempotent per key", async () => {
    h = await setupShapings();
    const harness = h;
    const { value } = await transact(harness.store.db, harness.deps.clock, async (u: FakeUnit) => {
      const r = reviewReq();
      return [await harness.reviews.open(u, r), await harness.reviews.open(u, r)];
    });
    expect(value[0]).toEqual(value[1]);
    const { content } = reviewReq();
    expect(await harness.reviews.opened(harness.store.db)).toMatchObject([
      { version: 2, content, state: "open", reason: null },
    ]);
  });

  test("Withdrawing twice changes nothing", async () => {
    h = await setupShapings();
    const harness = h;
    await transact(harness.store.db, harness.deps.clock, async (u: FakeUnit) => {
      const id = must(await harness.reviews.open(u, reviewReq()));
      await harness.reviews.withdraw(u, id, "first");
      await harness.reviews.withdraw(u, id, "second");
      await harness.reviews.withdraw(u, idOf("request", "unknown"), "third");
    });
    expect(await harness.reviews.opened(harness.store.db)).toMatchObject([
      { state: "withdrawn", reason: "first" },
    ]);
  });

  test("in-unit writes roll back with the Shaping", async () => {
    h = await setupShapings();
    const harness = h;
    await expect(
      transact(harness.store.db, harness.deps.clock, async (u: FakeUnit) => {
        await harness.changes.create(u, req());
        await harness.reviews.open(u, reviewReq("k"));
        throw new Error("boom");
      }),
    ).rejects.toThrow("boom");
    expect(await harness.changes.changes(harness.store.db)).toEqual([]);
    expect(await harness.reviews.opened(harness.store.db)).toEqual([]);
    expect(harness.bus.published).toEqual([]);
  });

  test("a committed unit records the creation event", async () => {
    h = await setupShapings();
    const harness = h;
    const { events } = await transact(harness.store.db, harness.deps.clock, async (u: FakeUnit) =>
      harness.changes.create(u, req()),
    );
    expect(events.map((e) => e.type)).toEqual(["change.created"]);
  });
});
