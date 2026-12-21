import { describe, expect, test } from "bun:test";
import { ManualClock, noopLogger } from "@livespec/contracts/fakes";
import type { Logger, LogFields } from "@livespec/contracts";
import { transact } from "@livespec/store";
import { ManualScheduler } from "@livespec/usage/testing";
import {
  AppSettingsToken,
  EffectDispatcherToken,
  EventBusToken,
  FailedEffectsToken,
  OutboxRetentionToken,
  ShapingsToken,
} from "../../../apps/web/src/lib/server/composition/tokens.ts";
import {
  DuplicateEffectKindError,
  type EffectHandlerContribution,
} from "../../../apps/web/src/lib/server/composition/wire-effects.ts";
import { startEffects } from "../../../apps/web/src/lib/server/composition/wire.ts";
import { approvable, REPO, setup } from "./support/app-setup.ts";

type Entry = { level: string; message: string; fields?: LogFields | undefined };

/** A logger that records its lines; tests in tests/web define their own. */
function recordingLogger(): Logger & { entries: Entry[] } {
  const entries: Entry[] = [];
  const at =
    (level: string) =>
    (message: string, fields?: LogFields): void => {
      entries.push({ level, message, fields });
    };
  const logger: Logger & { entries: Entry[] } = {
    ...noopLogger,
    entries,
    debug: at("debug"),
    info: at("info"),
    warn: at("warn"),
    error: at("error"),
    child: () => logger,
  };
  return logger;
}

/** A manual scheduler that counts the timer callbacks it runs. */
class CountingScheduler extends ManualScheduler {
  fired = 0;

  override schedule(callback: () => void, delayMs: number): () => void {
    return super.schedule(() => {
      this.fired++;
      callback();
    }, delayMs);
  }
}

const deferred = () => {
  let resolve: () => void = () => {};
  const promise = new Promise<void>((r) => {
    resolve = r;
  });
  return { promise, resolve };
};

const contribution = (
  kind: string,
  handler: () => Promise<void>,
  module = "test",
): EffectHandlerContribution => ({ module, handlers: () => ({ [kind]: handler }) });

const effect = (kind: string, key = `${kind}:1`) => ({
  kind,
  idempotencyKey: key,
  payload: { n: 1 },
});

const stateOf = async (db: Awaited<ReturnType<typeof setup>>["ts"]["db"]) =>
  (await db.selectFrom("store_effects").select(["kind", "state"]).execute()).map(
    (r) => `${r.kind}:${r.state}`,
  );

describe("app-wide effects dispatcher", () => {
  test("any command's effect runs without the timer", async () => {
    const scheduler = new CountingScheduler();
    const ran = deferred();
    let calls = 0;
    const { ts, app, clock } = await setup({
      scheduler,
      effectHandlers: [
        contribution("test.ping", async () => {
          calls++;
          ran.resolve();
        }),
      ],
    });
    await using _ts = ts;
    await startEffects(app);
    const pendingTimers = scheduler.pending();
    await transact(ts.db, clock, (uow) => uow.enqueueEffect(effect("test.ping")));
    await ran.promise;
    await app.resolve(EffectDispatcherToken).wake();
    expect(calls).toBe(1);
    expect(await stateOf(ts.db)).toEqual(["test.ping:done"]);
    expect(scheduler.fired).toBe(0);
    expect(scheduler.pending()).toBe(pendingTimers);
    await app.dispose();
  }, 5000);

  test("a duplicate effect kind fails composition", async () => {
    const clash = await setup({
      effectHandlers: [contribution("shaping.issue-comment", async () => {})],
    });
    await using _clash = clash.ts;
    expect(() => clash.app.resolve(EffectDispatcherToken)).toThrow(DuplicateEffectKindError);
    expect(() => clash.app.resolve(EffectDispatcherToken)).toThrow(
      /shaping\.issue-comment.*shapings.*test/s,
    );
    await clash.app.dispose();
  }, 5000);

  test("effects are not woken by events", async () => {
    const scheduler = new ManualScheduler();
    let calls = 0;
    const { ts, app, clock } = await setup({
      scheduler,
      effectHandlers: [
        contribution("test.ping", async () => {
          calls++;
        }),
      ],
    });
    await using _ts = ts;
    await startEffects(app);
    const dispatcher = app.resolve(EffectDispatcherToken);
    let wakes = 0;
    const wake = dispatcher.wake.bind(dispatcher);
    dispatcher.wake = () => {
      wakes++;
      return wake();
    };
    const now = clock.now().getTime();
    await ts.db
      .insertInto("store_effects")
      .values({
        kind: "test.ping",
        idempotency_key: "raw:1",
        payload: "null",
        state: "pending",
        consecutive_failures: 0,
        next_attempt_at: now,
        last_error: null,
        created_at: now,
        updated_at: now,
      })
      .execute();
    const bus = app.resolve(EventBusToken);
    for (const type of ["shaping.approved", "reviews.changed", "scouts.changed"]) {
      const event: unknown = {
        id: `e-${type}`,
        type,
        occurredAt: clock.now(),
        projectId: "p",
        payload: {},
      };
      await bus.publish([event as never]);
    }
    expect(wakes).toBe(0);
    expect(calls).toBe(0);
    await app.dispose();
  }, 5000);

  test("failed effect is logged at error", async () => {
    const logger = recordingLogger();
    const scheduler = new ManualScheduler();
    const clock = new ManualClock(new Date(0));
    const { ts, app } = await setup({
      logger,
      clock,
      scheduler,
      effectHandlers: [
        contribution("test.fail", async () => {
          throw new Error("boom");
        }),
      ],
    });
    await using _ts = ts;
    const dispatcher = app.resolve(EffectDispatcherToken);
    await transact(ts.db, clock, (uow) => uow.enqueueEffect(effect("test.fail", "fail-key")));
    for (const wait of [0, 1000, 2000]) {
      clock.advance(wait);
      await dispatcher.runDue();
    }
    const lines = logger.entries.filter(
      (e) => e.level === "error" && e.message === "effect failed",
    );
    expect(lines).toHaveLength(1);
    expect(lines[0]?.fields).toEqual({ kind: "test.fail", key: "fail-key" });
    await app.dispose();
  }, 5000);

  const failedRow = async (
    db: Awaited<ReturnType<typeof setup>>["ts"]["db"],
    now: number,
    state: "failed" | "pending",
    nextAttemptAt = now,
  ) =>
    (
      await db
        .insertInto("store_effects")
        .values({
          kind: "test.ping",
          idempotency_key: `row:${state}:${now}`,
          payload: "null",
          state,
          consecutive_failures: state === "failed" ? 3 : 0,
          next_attempt_at: nextAttemptAt,
          last_error: state === "failed" ? "boom" : null,
          created_at: now,
          updated_at: now,
        })
        .returning("id")
        .executeTakeFirstOrThrow()
    ).id;

  test("retry through the failed effects service runs the effect", async () => {
    const scheduler = new ManualScheduler();
    let calls = 0;
    const { ts, app, clock } = await setup({
      scheduler,
      effectHandlers: [
        contribution("test.ping", async () => {
          calls++;
        }),
      ],
    });
    await using _ts = ts;
    await startEffects(app);
    const id = await failedRow(ts.db, clock.now().getTime(), "failed");
    const failedEffects = app.resolve(FailedEffectsToken);
    expect(await failedEffects.list()).toHaveLength(1);
    expect(await failedEffects.retry(id)).toBe(true);
    expect(calls).toBe(1);
    expect(await stateOf(ts.db)).toEqual(["test.ping:done"]);
    expect(await failedEffects.list()).toEqual([]);
    await app.dispose();
  }, 5000);

  test("retry of an effect that is not failed", async () => {
    const scheduler = new ManualScheduler();
    let calls = 0;
    const { ts, app, clock } = await setup({
      scheduler,
      effectHandlers: [
        contribution("test.ping", async () => {
          calls++;
        }),
      ],
    });
    await using _ts = ts;
    await startEffects(app);
    const now = clock.now().getTime();
    const id = await failedRow(ts.db, now, "pending", now + 60_000);
    const failedEffects = app.resolve(FailedEffectsToken);
    expect(await failedEffects.retry(id)).toBe(false);
    expect(await failedEffects.retry(id + 1000)).toBe(false);
    expect(calls).toBe(0);
    await app.dispose();
  }, 5000);

  test("retry of a still-failing effect returns it to pending and leaves the list", async () => {
    const scheduler = new ManualScheduler();
    let calls = 0;
    const { ts, app, clock } = await setup({
      scheduler,
      effectHandlers: [
        contribution("test.ping", async () => {
          calls++;
          throw new Error("still down");
        }),
      ],
    });
    await using _ts = ts;
    await startEffects(app);
    const id = await failedRow(ts.db, clock.now().getTime(), "failed");
    const failedEffects = app.resolve(FailedEffectsToken);
    expect(await failedEffects.retry(id)).toBe(true);
    expect(calls).toBe(1);
    expect(await failedEffects.list()).toEqual([]);
    expect(await stateOf(ts.db)).toEqual(["test.ping:pending"]);
    await app.dispose();
  }, 5000);

  test("outbox retention reads the app setting", async () => {
    const day = 86_400_000;
    const clock = new ManualClock(new Date("2026-12-21T00:00:00Z"));
    const { ts, app } = await setup({ clock });
    await using _ts = ts;
    const settings = app.resolve(AppSettingsToken);
    const changed = await settings.change((await settings.get()).version, {
      outboxRetentionDays: 7,
    });
    if (!changed.ok) throw new Error(changed.error.code);
    const now = clock.now().getTime();
    const rows = [
      ["old", now - 8 * day],
      ["recent", now - 6 * day],
    ] as const;
    for (const [key, at] of rows) {
      await ts.db
        .insertInto("store_effects")
        .values({
          kind: "test.ping",
          idempotency_key: key,
          payload: '{"secret":1}',
          state: "done",
          consecutive_failures: 0,
          next_attempt_at: at,
          last_error: "earlier",
          created_at: at,
          updated_at: at,
        })
        .execute();
    }
    await app.resolve(OutboxRetentionToken).run();
    const stored = await ts.db
      .selectFrom("store_effects")
      .select(["idempotency_key", "payload", "last_error"])
      .orderBy("idempotency_key")
      .execute();
    expect(stored).toEqual([
      { idempotency_key: "old", payload: "null", last_error: null },
      { idempotency_key: "recent", payload: '{"secret":1}', last_error: "earlier" },
    ]);
    await app.dispose();
  }, 5000);

  test("a Shaping approval reaches the forge without runDue", async () => {
    const scheduler = new ManualScheduler();
    const { ts, app, forge, projectId } = await setup({ scheduler });
    await using _ts = ts;
    await startEffects(app);
    const commented = deferred();
    const comment = forge.comment.bind(forge);
    forge.comment = async (...args: Parameters<typeof comment>) => {
      const result = await comment(...args);
      commented.resolve();
      return result;
    };
    const id = await approvable(app, projectId);
    const approved = await app.resolve(ShapingsToken).approve(id, "user");
    if (!approved.ok) throw new Error(approved.error.code);
    await commented.promise;
    await app.resolve(EffectDispatcherToken).wake();
    const issue = await forge.getIssue(REPO, 1);
    if (!issue.ok) throw new Error(issue.error.code);
    expect(issue.value.comments).toHaveLength(1);
    await app.dispose();
  }, 5000);
});
