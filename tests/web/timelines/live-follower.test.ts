import { describe, expect, test } from "bun:test";
import { createLiveFollower } from "../../../apps/web/src/lib/features/timelines/domain.ts";
import { createMutationCover } from "../../../apps/web/src/lib/shared/domain/mutation-cover.ts";

const COVER_KEY = "stack";
/** Lets every queued microtask run. */
const settle = () => new Promise<void>((done) => setImmediate(done));

/** A follower of data at version "1", read again by hand-driven refreshes. */
function setup(options: { carriesVersion: boolean } = { carriesVersion: true }) {
  const limits = new Set<() => void>();
  const cover = createMutationCover<void>(
    (release) => release(),
    (_ms, f) => {
      limits.add(f);
      return () => void limits.delete(f);
    },
  );
  const pending = new Set<() => void>();
  const world = { shown: "1" as string | undefined, server: "1", reads: 0, failing: false };
  const follower = createLiveFollower({
    shown: () => world.shown,
    async refresh() {
      world.reads += 1;
      if (world.failing) throw new Error("offline");
      if (options.carriesVersion) world.shown = world.server;
    },
    cover: {
      covered: () => cover.covered(COVER_KEY),
      onRelease: (listener) => cover.onRelease(COVER_KEY, listener),
    },
    after(_ms, f) {
      pending.add(f);
      return () => {
        pending.delete(f);
      };
    },
  });
  return {
    world,
    follower,
    onRelease: (listener: () => void) => cover.onRelease(COVER_KEY, listener),
    /** The server moved to `token` and the stream says so. */
    async live(token: string, final = false) {
      world.server = token;
      follower.observe(token, final);
      await settle();
    },
    /** Runs a command until `finish` is called. */
    command() {
      const call = Promise.withResolvers<void>();
      const done = cover.run(
        COVER_KEY,
        () => call.promise,
        () => undefined,
      );
      return async () => {
        call.resolve();
        await done;
        await settle();
      };
    },
    /** The running commands reach the limit of their cover. */
    async passLimit() {
      for (const f of limits) f();
      await settle();
    },
    async fireRetry() {
      const due = [...pending];
      pending.clear();
      for (const f of due) f();
      await settle();
    },
    pending,
  };
}

test("only a token that differs from the shown version reads again", async () => {
  const t = setup();
  await t.live("1");
  expect(t.world.reads).toBe(0);
  await t.live("2");
  expect(t.world).toMatchObject({ reads: 1, shown: "2" });
});

test("data newer than a lagging stream is read once, not in a loop", async () => {
  const t = setup();
  t.world.server = "3";
  t.follower.observe("2", false);
  await settle();
  t.follower.observe("2", false);
  await settle();
  expect(t.world).toMatchObject({ reads: 1, shown: "3" });
});

test("data without a version is read once per token", async () => {
  const t = setup({ carriesVersion: false });
  await t.live("1");
  await t.live("2");
  await t.live("2");
  expect(t.world.reads).toBe(1);
  await t.live("3");
  expect(t.world.reads).toBe(2);
});

test("a first read that failed is read again on a token", async () => {
  const t = setup();
  t.world.shown = undefined;
  await t.live("1");
  expect(t.world).toMatchObject({ reads: 1, shown: "1" });
});

describe("while a command of the page runs", () => {
  test("nothing is read, nor after it when its response brought the version", async () => {
    const t = setup();
    const finish = t.command();
    await t.live("2");
    expect(t.world.reads).toBe(0);
    t.world.shown = "2";
    await finish();
    expect(t.world.reads).toBe(0);
  });

  test("what its response did not bring is read once at the release", async () => {
    const t = setup({ carriesVersion: false });
    const finish = t.command();
    await t.live("2");
    await t.live("3");
    expect(t.world.reads).toBe(0);
    await finish();
    expect(t.world.reads).toBe(1);
  });

  test("reads go on once the command hangs past the limit of its cover", async () => {
    const t = setup();
    const finish = t.command();
    await t.live("2");
    await t.passLimit();
    await t.live("3");
    expect(t.world).toMatchObject({ reads: 2, shown: "3" });
    await finish();
    expect(t.world.reads).toBe(2);
  });

  test("a due retry waits as well", async () => {
    const t = setup();
    t.world.failing = true;
    await t.live("2");
    t.world.failing = false;
    const finish = t.command();
    await t.fireRetry();
    expect(t.world.reads).toBe(1);
    await finish();
    expect(t.world).toMatchObject({ reads: 2, shown: "2" });
  });

  test("a second command started at the release is waited for", async () => {
    const t = setup();
    const first = t.command();
    let second = async (): Promise<void> => {
      throw new Error("the second command did not start");
    };
    const off = t.onRelease(() => {
      off();
      second = t.command();
    });
    await t.live("2");
    await first();
    expect(t.world.reads).toBe(0);
    await second();
    expect(t.world.reads).toBe(1);
  });
});

test("a failed read is tried again, and the same token does not hurry it", async () => {
  const t = setup();
  t.world.failing = true;
  await t.live("2");
  await t.live("2");
  expect(t.world.reads).toBe(1);
  t.world.failing = false;
  await t.fireRetry();
  expect(t.world).toMatchObject({ reads: 2, shown: "2" });
});

describe("final data", () => {
  test("is read once more when it turns final, then no longer", async () => {
    const t = setup();
    await t.live("2");
    await t.live("3", true);
    expect(t.world.reads).toBe(2);
    await t.live("4", true);
    expect(t.world.reads).toBe(2);
  });

  test("an old copy that is final from the start is read once", async () => {
    const t = setup();
    await t.live("5", true);
    await t.live("6", true);
    expect(t.world).toMatchObject({ reads: 1, shown: "5" });
  });
});

test("dispose stops a waiting read and a pending retry", async () => {
  const waiting = setup();
  const finish = waiting.command();
  await waiting.live("2");
  waiting.follower.dispose();
  await finish();
  expect(waiting.world.reads).toBe(0);

  const failed = setup();
  failed.world.failing = true;
  await failed.live("2");
  failed.follower.dispose();
  expect(failed.pending.size).toBe(0);
});

test("data that turned final after its last read is read at the next token", async () => {
  const t = setup();
  await t.live("2");
  t.follower.observe("2", true);
  await settle();
  expect(t.world.reads).toBe(1);
  await t.live("3", true);
  expect(t.world.reads).toBe(2);
});
