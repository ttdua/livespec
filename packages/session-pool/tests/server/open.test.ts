import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { idOf } from "@livespec/contracts";
import { createBed, type Bed } from "../testing/index.ts";
import {
  CHANGE,
  implementerRequest,
  mainRequest,
  openOk,
  replaceOk,
  scoutRequest,
  stateOf,
  until,
} from "../testing/support.ts";

let bed: Bed;
beforeEach(async () => {
  bed = await createBed({ originSet: false });
});
afterEach(async () => {
  await bed.pool.dispose();
  await bed.dispose();
});

describe("open", () => {
  test("Open is idempotent per generation", async () => {
    const [a, b] = await Promise.all([openOk(bed, mainRequest()), openOk(bed, mainRequest())]);
    expect(b).toBe(a);
    const listed = await bed.pool.listSessions({ changeId: CHANGE });
    expect(listed.map((s) => s.generation)).toEqual([1]);
  });

  test("opening answers the holder, in whatever state it is", async () => {
    const first = await openOk(bed, mainRequest());
    const next = await replaceOk(bed, first);
    expect(await openOk(bed, mainRequest())).toBe(next);
    await bed.pool.close(next);
    expect(await openOk(bed, mainRequest())).toBe(next);
    const listed = await bed.pool.listSessions({ changeId: CHANGE });
    expect(listed.map((s) => s.generation)).toEqual([1, 2]);
  });

  test("a session opened to follow another takes over its role and stops it", async () => {
    const first = await openOk(bed, implementerRequest({ taskId: "t-1" }));
    const other = await openOk(bed, implementerRequest({ taskId: "t-other" }));
    const next = await openOk(bed, implementerRequest({ taskId: "t-2", follows: first }));
    expect(await stateOf(bed, first)).toBe("closed");
    expect(await stateOf(bed, other)).toBe("pending");
    const listed = await bed.pool.listSessions({ changeId: CHANGE });
    expect(listed.filter((s) => s.current).map((s) => s.id)).toEqual([other, next]);
  });

  test("a session whose role cannot be taken over is still launched", async () => {
    const list = bed.repo.listBySubject.bind(bed.repo);
    const insert = bed.repo.insert.bind(bed.repo);
    bed.repo.insert = async (s) => {
      const stored = await insert(s);
      bed.repo.listBySubject = async () => {
        bed.repo.listBySubject = list;
        throw new TypeError("store down");
      };
      return stored;
    };
    const id = await openOk(bed, scoutRequest());
    expect(bed.logger.logs).toContainEqual({
      level: "warn",
      msg: "session role not taken over",
      fields: { sessionId: id, error: "TypeError" },
    });
    bed.origin.set("http://127.0.0.1:1");
    await until(async () => (await stateOf(bed, id)) === "idle");
  });

  test("a session that follows an unknown one holds the role of its own task", async () => {
    const id = await openOk(
      bed,
      implementerRequest({ taskId: "t-1", follows: idOf("session", "nope") }),
    );
    expect((await bed.repo.find(id))?.roleKey).toBe("t-1");
  });

  test("Brief is stored bounded", async () => {
    const id = await openOk(
      bed,
      scoutRequest({ brief: { kind: "change-main", summary: "x".repeat(6000) } }),
    );
    const brief = (await bed.repo.find(id))?.brief;
    expect(brief?.kind === "change-main" && brief.summary).toBe(`${"x".repeat(1999)}…`);
    expect(brief?.truncated).toBe(true);
  });

  test("Open without a brief stores none", async () => {
    const id = await openOk(bed, scoutRequest());
    expect(await bed.repo.find(id)).not.toHaveProperty("brief");
  });

  test("Orchestrator is refused", async () => {
    const r = await bed.pool.open({ ...scoutRequest(), role: "orchestrator" as never });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error.code).toBe("invalid-role");
  });

  test("Caller chooses the id", async () => {
    const request = scoutRequest({
      role: "reviewer",
      work: { kind: "reviewer" },
      id: idOf("session", "s-77"),
    });
    expect(await openOk(bed, request)).toBe(idOf("session", "s-77"));
    expect(await openOk(bed, request)).toBe(idOf("session", "s-77"));
    expect(await bed.pool.listSessions({ changeId: CHANGE })).toHaveLength(1);
  });

  test("A new session is pending until it launches", async () => {
    const id = await openOk(bed, scoutRequest());
    expect(await stateOf(bed, id)).toBe("pending");
    bed.origin.set("http://127.0.0.1:1");
    await until(async () => (await stateOf(bed, id)) === "idle");
  });
});
