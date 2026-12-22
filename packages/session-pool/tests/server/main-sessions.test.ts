import { afterEach, describe, expect, test } from "bun:test";
import { idOf } from "@livespec/contracts";
import { createBed, PROJECT, type Bed } from "../testing/index.ts";
import { poolMainSessions } from "../../src/server/main-sessions.ts";
import { CHANGE, enqueueOk, mainRequest, stateOf, until } from "../testing/support.ts";

let bed: Bed;
afterEach(async () => {
  await bed.pool.dispose();
  await bed.dispose();
});

const adapter = () =>
  poolMainSessions(bed.pool, async (r) =>
    r.changeId === CHANGE ? mainRequest({ generation: r.generation }) : undefined,
  );

describe("poolMainSessions", () => {
  test("open opens the main session of the generation", async () => {
    bed = await createBed({ tier: "deep" });
    const opened = await adapter().open({ projectId: PROJECT, changeId: CHANGE, generation: 1 });
    expect(opened.ok).toBe(true);
    if (!opened.ok) return;
    await until(async () => (await stateOf(bed, opened.value)) === "idle");
  });

  test("an unknown change is unavailable", async () => {
    bed = await createBed({ tier: "deep" });
    const opened = await adapter().open({
      projectId: PROJECT,
      changeId: idOf("change", "other"),
      generation: 1,
    });
    expect(!opened.ok && opened.error.code).toBe("unavailable");
  });

  test("replace, interrupt and close answer through the pool", async () => {
    bed = await createBed({ tier: "deep" });
    const main = adapter();
    const opened = await main.open({ projectId: PROJECT, changeId: CHANGE, generation: 1 });
    if (!opened.ok) throw new Error("open failed");
    await until(async () => (await stateOf(bed, opened.value)) === "idle");
    await enqueueOk(bed, opened.value, "notice", "unread");
    const replaced = await main.replace({ changeId: CHANGE, from: opened.value, generation: 2 });
    expect(replaced.ok).toBe(true);
    await until(async () => (await stateOf(bed, opened.value)) === "closed");
    if (!replaced.ok) return;
    expect((await main.interrupt(replaced.value)).ok).toBe(true);
    await main.close(replaced.value);
    await until(async () => (await stateOf(bed, replaced.value)) === "closed");
    const missing = await main.interrupt(idOf("session", "nope"));
    expect(!missing.ok && missing.error.code).toBe("unavailable");
  });
});
