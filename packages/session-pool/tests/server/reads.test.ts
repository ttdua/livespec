import { afterEach, describe, expect, test } from "bun:test";
import { createBed, type Bed } from "../testing/index.ts";
import {
  CHANGE,
  enqueueOk,
  mainRequest,
  openIdle,
  scoutRequest,
  stateOf,
  until,
} from "../testing/support.ts";

let bed: Bed;
afterEach(async () => {
  await bed.pool.dispose();
  await bed.dispose();
});

describe("reads", () => {
  test("List does not touch the agent", async () => {
    bed = await createBed({
      models: [
        { id: "model-a", tier: "deep" },
        { id: "model-b", tier: "basic" },
      ],
    });
    await openIdle(bed, mainRequest());
    await openIdle(bed, scoutRequest({ taskId: "a" }));
    await openIdle(bed, scoutRequest({ taskId: "b" }));
    const calls: string[] = [];
    for (const name of ["state", "create", "resume", "deliver", "interrupt", "close"] as const) {
      const original = bed.port[name].bind(bed.port);
      Object.assign(bed.port, {
        [name]: (...a: never[]) => {
          calls.push(name);
          return (original as (...x: unknown[]) => unknown)(...a);
        },
      });
    }
    const views = await bed.pool.listSessions({ changeId: CHANGE });
    expect(views.map((v) => v.role)).toEqual(["main", "scout", "scout"]);
    expect(views.every((v) => v.state === "idle" && v.model !== null)).toBe(true);
    expect(calls).toEqual([]);
  });

  test("Detail is read by row", async () => {
    bed = await createBed();
    const id = await openIdle(bed, scoutRequest({ cwd: "/w" }));
    const diff = { path: "/w/a.ts", oldText: "a\nb", newText: "a\nc\nd" };
    for (const name of ["one", "two"]) {
      bed.port.emit(id, { kind: "tool-call", name, status: "completed" });
    }
    bed.port.emit(id, { kind: "tool-call", name: "Edit a.ts", status: "completed", diffs: [diff] });
    await until(async () => (await bed.repo.find(id))?.activityVersion === 3);
    const page = await bed.pool.latestActivity(id, { limit: 2 });
    expect(page.map((r) => r.seq)).toEqual([2, 3]);
    expect(page[1]?.summary?.files).toEqual([{ path: "a.ts", added: 2, removed: 1 }]);
    expect(JSON.stringify(page)).not.toContain("a\\nc");
    expect((await bed.pool.activityDetail(id, 3))?.diffs).toStrictEqual([
      { ...diff, path: "a.ts", cut: false },
    ]);
  });

  test("Activity pages by sequence", async () => {
    bed = await createBed();
    const id = await openIdle(bed, scoutRequest());
    await enqueueOk(bed, id, "instruction", "go");
    await until(async () => (await stateOf(bed, id)) === "running");
    for (let i = 1; i <= 5; i++) {
      bed.port.emit(id, { kind: "tool-call", name: `tool-${i}`, status: "started" });
    }
    await until(async () => (await bed.repo.find(id))?.activityVersion === 5);
    const page = await bed.pool.activity(id, { after: 2, limit: 2 });
    expect(page.map((r) => r.seq)).toEqual([3, 4]);
  });
});
