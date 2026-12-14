import { describe, expect, test } from "bun:test";
import { idOf } from "@livespec/contracts";
import { createCloneJobStore } from "../../../apps/web/src/lib/features/projects/server/clone-job-store.ts";

const id = idOf("project", "p1");
const never = () => new Promise<void>(() => {});

describe("CloneJobStore", () => {
  test("begin, update, finish notify watchers", () => {
    const store = createCloneJobStore();
    let calls = 0;
    store.watch(id, () => calls++);
    store.begin(id, never());
    expect(store.state(id)).toEqual({ outcome: "running" });
    store.update(id, { phase: "receiving", percent: 40 });
    expect(store.state(id)).toEqual({ outcome: "running", phase: "receiving", percent: 40 });
    store.finish(id, "succeeded");
    expect(store.state(id)).toEqual({ outcome: "succeeded" });
    expect(calls).toBe(3);
  });

  test("an unwatched watcher is not notified", () => {
    const store = createCloneJobStore();
    let calls = 0;
    const off = store.watch(id, () => calls++);
    off();
    store.begin(id, never());
    expect(calls).toBe(0);
  });

  test("cancel after finish changes nothing", () => {
    const store = createCloneJobStore();
    const signal = store.begin(id, never());
    store.finish(id, "succeeded");
    store.cancel(id);
    expect(signal.aborted).toBe(false);
    expect(store.state(id)).toEqual({ outcome: "succeeded" });
  });

  test("cancel for an unknown id is a no-op", () => {
    expect(() => createCloneJobStore().cancel(id)).not.toThrow();
  });

  test("cancel while running aborts the signal", () => {
    const store = createCloneJobStore();
    const signal = store.begin(id, never());
    store.cancel(id);
    expect(signal.aborted).toBe(true);
  });

  test("update after finish is ignored", () => {
    const store = createCloneJobStore();
    store.begin(id, never());
    store.finish(id, { failed: "unauthorized" });
    store.update(id, { phase: "receiving", percent: 90 });
    expect(store.state(id)).toEqual({ outcome: { failed: "unauthorized" } });
  });

  test("abortAll aborts running jobs and awaits their done promises", async () => {
    const store = createCloneJobStore();
    let end = () => {};
    const done = new Promise<void>((r) => (end = r));
    const signal = store.begin(id, done);
    let settled = false;
    const all = store.abortAll().then(() => (settled = true));
    await Promise.resolve();
    expect(signal.aborted).toBe(true);
    expect(settled).toBe(false);
    end();
    await all;
    expect(settled).toBe(true);
  });

  test("clear empties the store", () => {
    const store = createCloneJobStore();
    store.begin(id, never());
    store.clear();
    expect(store.state(id)).toBeUndefined();
  });
});
