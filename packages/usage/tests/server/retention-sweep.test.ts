import { afterAll, expect, test } from "bun:test";
import { idOf, type DomainEvent } from "@livespec/contracts";
import { createRetentionSweep } from "../../src/server/retention-sweep.ts";
import { setupUsage, usageRecord } from "../testing.ts";

const DAY = 86_400_000;
const beds: Awaited<ReturnType<typeof setupUsage>>[] = [];
afterAll(() => Promise.all(beds.map((b) => b.dispose())));

async function bed(beforeDelete?: () => Promise<void>) {
  const b = await setupUsage();
  beds.push(b);
  const sweep = createRetentionSweep({
    ...b.deps,
    scheduler: b.scheduler,
    ...(beforeDelete === undefined ? {} : { beforeDelete }),
  });
  return { ...b, sweep };
}

type Bed = Awaited<ReturnType<typeof bed>>;

const ago = (b: Bed, days: number) => new Date(b.clock.now().getTime() - days * DAY);
const stored = async (b: Bed) => (await b.usage.list({})).length;

async function seed(b: Bed) {
  for (const days of [93, 92, 1]) {
    await b.usage.record(usageRecord({ id: idOf("usage-record", `r${days}`), at: ago(b, days) }));
    await b.emit([
      {
        id: idOf("event", `e${days}`),
        type: "change.created",
        occurredAt: ago(b, days),
        projectId: idOf("project", "proj-a"),
        payload: { changeId: idOf("change", "c"), name: "n" },
      } satisfies DomainEvent,
    ]);
  }
}

const facts = async (b: Bed) =>
  (await b.db.selectFrom("usage_change_events").selectAll().execute()).length;

test("records older than the retention are removed", async () => {
  const b = await bed();
  await seed(b);
  b.sweep.start();
  await b.sweep.settled();
  expect(await stored(b)).toBe(2);
  expect(await facts(b)).toBe(2);
  expect((await b.usage.list({})).map((r) => r.id)).not.toContain("r93");
  await b.sweep.stop();
});

test("sweep repeats daily", async () => {
  const b = await bed();
  b.sweep.start();
  await b.sweep.settled();
  for (let i = 0; i < 2; i++) {
    b.scheduler.advance(DAY);
    await b.sweep.settled();
  }
  expect(b.logger.entries.filter((e) => e.level === "info")).toHaveLength(3);
  await b.sweep.stop();
});

test("a failed run does not stop the sweep", async () => {
  let calls = 0;
  const b = await bed(async () => {
    if (++calls === 1) throw new Error("boom");
  });
  await seed(b);
  b.sweep.start();
  await b.sweep.settled();
  expect(b.logger.entries.some((e) => e.level === "warn")).toBe(true);
  expect(await stored(b)).toBe(3);
  b.scheduler.advance(DAY);
  await b.sweep.settled();
  expect(await stored(b)).toBe(2);
  await b.sweep.stop();
});

test("a shorter retention applies on the next run", async () => {
  const b = await bed();
  await seed(b);
  b.sweep.start();
  await b.sweep.settled();
  expect(await stored(b)).toBe(2);
  await b.settings.update(1, { retentionDays: 30 });
  b.scheduler.advance(DAY);
  await b.sweep.settled();
  expect(await stored(b)).toBe(1);
  await b.sweep.stop();
});

function gate() {
  let release = (): void => undefined;
  const opened = new Promise<void>((r) => {
    release = r;
  });
  return { opened, release };
}

test("a slow run delays the next schedule", async () => {
  const g = gate();
  const held = Promise.withResolvers<void>();
  const b = await bed(() => {
    held.resolve();
    return g.opened;
  });
  b.sweep.start();
  await held.promise;
  expect(b.scheduler.pending()).toBe(0);
  g.release();
  await b.sweep.settled();
  expect(b.scheduler.pending()).toBe(1);
  await b.sweep.stop();
});

test("stop during a run does not reschedule", async () => {
  const g = gate();
  const b = await bed(() => g.opened);
  b.sweep.start();
  const stopping = b.sweep.stop();
  g.release();
  await stopping;
  expect(b.scheduler.pending()).toBe(0);
});

test("stop cancels the pending timer", async () => {
  const b = await bed();
  b.sweep.start();
  await b.sweep.settled();
  expect(b.scheduler.pending()).toBe(1);
  await b.sweep.stop();
  expect(b.scheduler.pending()).toBe(0);
});

test("start while running or scheduled does not create a second loop", async () => {
  const g = gate();
  let calls = 0;
  const b = await bed(() => {
    calls += 1;
    return g.opened;
  });
  b.sweep.start();
  b.sweep.start();
  g.release();
  await b.sweep.settled();
  b.sweep.start();
  await b.sweep.settled();
  expect(calls).toBe(1);
  expect(b.scheduler.pending()).toBe(1);
  await b.sweep.stop();
});

test("setupUsage dispose stops the sweep", async () => {
  const b = await setupUsage();
  b.sweep.start();
  await b.sweep.settled();
  expect(b.scheduler.pending()).toBe(1);
  await b.dispose();
  expect(b.scheduler.pending()).toBe(0);
});

test("an invalid stored retention deletes nothing, warns and still reschedules", async () => {
  const b = await setupUsage();
  beds.push(b);
  const sweep = createRetentionSweep({
    ...b.deps,
    scheduler: b.scheduler,
    settings: { get: async () => ({ version: 1, value: { retentionDays: 0 } }) },
  });
  await b.usage.record(usageRecord({ id: idOf("usage-record", "old"), at: new Date(0) }));
  sweep.start();
  await sweep.settled();
  expect((await b.usage.list({})).length).toBe(1);
  expect(b.logger.entries.some((e) => e.level === "warn")).toBe(true);
  expect(b.scheduler.pending()).toBe(1);
  await sweep.stop();
});
