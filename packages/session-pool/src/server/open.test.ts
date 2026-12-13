import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { createBed, type Bed } from "../testing/index.ts";
import { CHANGE, mainRequest, openOk, scoutRequest, stateOf, until } from "../testing/support.ts";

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
    const a = await openOk(bed, mainRequest());
    const b = await openOk(bed, mainRequest());
    expect(b).toBe(a);
    expect(await bed.pool.listSessions({ changeId: CHANGE })).toHaveLength(1);
  });

  test("Orchestrator is refused", async () => {
    const r = await bed.pool.open({ ...scoutRequest(), role: "orchestrator" as never });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error.code).toBe("invalid-role");
  });

  test("A new session is pending until it launches", async () => {
    const id = await openOk(bed, scoutRequest());
    expect(await stateOf(bed, id)).toBe("pending");
    bed.origin.set("http://127.0.0.1:1");
    await until(async () => (await stateOf(bed, id)) === "idle");
  });
});
