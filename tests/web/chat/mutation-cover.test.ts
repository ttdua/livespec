import { expect, test } from "bun:test";
import { createMutationCover } from "../../../apps/web/src/lib/features/chat/domain/mutation-cover.ts";
import { createVersionFollower } from "../../../apps/web/src/lib/features/chat/domain/version-follower.ts";
import type { ChatVersions } from "../../../apps/web/src/lib/features/chat/domain/views.ts";

const v = (latest: number, routing = 0, items = 0, forge = 0): ChatVersions => ({
  latest,
  routing,
  items,
  forge,
});

/** A `defer` the test runs by hand, standing in for "after the response was applied". */
function manual() {
  const queue: (() => void)[] = [];
  return {
    defer: (f: () => void) => queue.push(f),
    flush: () => queue.splice(0).forEach((f) => f()),
  };
}

test("a project is covered while its mutation runs and until the deferred release", async () => {
  const later = manual();
  const cover = createMutationCover<ChatVersions>(later.defer);
  expect(cover.covered("p1")).toBe(false);
  let finish = (): void => undefined;
  const run = cover.run(
    "p1",
    () => new Promise<string>((done) => (finish = () => done("ok"))),
    () => v(1),
  );
  expect(cover.covered("p1")).toBe(true);
  expect(cover.covered("p2")).toBe(false);
  finish();
  expect(await run).toBe("ok");
  expect(cover.covered("p1")).toBe(true);
  later.flush();
  expect(cover.covered("p1")).toBe(false);
});

test("release hands the versions the response carried to the listeners", async () => {
  const later = manual();
  const cover = createMutationCover<ChatVersions>(later.defer);
  const released: (ChatVersions | undefined)[] = [];
  cover.onRelease("p1", (baseline) => released.push(baseline));
  await cover.run(
    "p1",
    async () => "ok",
    () => v(2),
  );
  later.flush();
  expect(released).toEqual([v(2)]);
});

test("a failed mutation releases without a baseline", async () => {
  const later = manual();
  const cover = createMutationCover<ChatVersions>(later.defer);
  const released: (ChatVersions | undefined)[] = [];
  cover.onRelease("p1", (baseline) => released.push(baseline));
  await expect(
    cover.run(
      "p1",
      () => Promise.reject(new Error("refused")),
      () => v(2),
    ),
  ).rejects.toThrow("refused");
  later.flush();
  expect(released).toEqual([undefined]);
  expect(cover.covered("p1")).toBe(false);
});

test("overlapping mutations release once, when both are done", async () => {
  const later = manual();
  const cover = createMutationCover<ChatVersions>(later.defer);
  const released: unknown[] = [];
  cover.onRelease("p1", (b) => released.push(b));
  await Promise.all([
    cover.run(
      "p1",
      async () => 1,
      () => v(1),
    ),
    cover.run(
      "p1",
      async () => 2,
      () => v(2),
    ),
  ]);
  later.flush();
  expect(released).toHaveLength(1);
  expect(cover.covered("p1")).toBe(false);
});

test("the first value only sets the baseline", () => {
  const follower = createVersionFollower();
  expect(follower.observe(v(1), false)).toBeUndefined();
  expect(follower.observe(v(2), false)).toEqual({ before: v(1), now: v(2) });
});

test("the versions of the mutation's own response do not trigger a refresh", () => {
  const follower = createVersionFollower();
  follower.observe(v(1), false);
  expect(follower.observe(v(2), true)).toBeUndefined();
  follower.rebase(v(2));
  expect(follower.flush()).toBeUndefined();
});

test("an event during a send triggers a refresh after release", () => {
  const follower = createVersionFollower();
  follower.observe(v(1), false);
  // The send's response carries latest 2; the orchestrator's reply raised it to 3 meanwhile.
  expect(follower.observe(v(3), true)).toBeUndefined();
  follower.rebase(v(2));
  expect(follower.flush()).toEqual({ before: v(2), now: v(3) });
  expect(follower.flush()).toBeUndefined();
});

test("a skipped value is never lost when the mutation failed", () => {
  const follower = createVersionFollower();
  follower.observe(v(1), false);
  expect(follower.observe(v(1, 1), true)).toBeUndefined();
  expect(follower.flush()).toEqual({ before: v(1), now: v(1, 1) });
});

test("a change of forge alone is reported", () => {
  const follower = createVersionFollower();
  follower.observe(v(1), false);
  expect(follower.observe(v(1, 0, 0, 1), false)).toEqual({ before: v(1), now: v(1, 0, 0, 1) });
});

test("a forge change a mutation's response carried is still reported, and only that", () => {
  const follower = createVersionFollower();
  follower.observe(v(1), false);
  expect(follower.observe(v(2, 0, 0, 1), true)).toBeUndefined();
  follower.rebase(v(2, 0, 0, 1));
  expect(follower.flush()).toEqual({ before: v(2), now: v(2, 0, 0, 1) });
  expect(follower.flush()).toBeUndefined();
});
