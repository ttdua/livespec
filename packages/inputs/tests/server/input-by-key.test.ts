import { afterEach, describe, expect, test } from "bun:test";
import { idOf } from "@livespec/contracts";
import { sqliteInputsRepositories } from "../../src/store/index.ts";
import { setupInputs } from "../testing.ts";

let current: Awaited<ReturnType<typeof setupInputs>> | undefined;
const setup = async () => (current = await setupInputs());
afterEach(() => current?.dispose());

const S1 = idOf("session", "s-1");
const CONTEXT_KEY = "change:c-1:context";

describe("byKey", () => {
  test("Known key in one query", async () => {
    const s = await setup();
    const made = [];
    for (let n = 1; n <= 20; n++) {
      const key = n === 7 ? CONTEXT_KEY : `k-${n}`;
      const r = await s.queue.enqueue({
        projectId: "p-1",
        sessionId: "s-1",
        class: "instruction",
        text: `text ${n}`,
        idempotencyKey: key,
      });
      if (!r.ok) throw new Error(r.error.code);
      made.push(r.value.input);
    }
    const target = made[6];
    if (target === undefined) throw new Error("missing target");
    const repo = sqliteInputsRepositories(s.db).inputs;
    await repo.markDelivered(target.id, S1, "started", s.clock.now());

    s.queries.reset();
    const found = await s.queue.byKey(CONTEXT_KEY);
    expect(found?.id).toBe(target.id);
    expect(found?.state).toBe("delivered");
    expect(s.queries.count).toBe(1);
    const span = s.tracer.spans.at(-1);
    expect(span?.name).toBe("inputs.by-key");
    expect(span?.attributes["input.id"]).toBe(target.id);
  });

  test("Unknown key", async () => {
    const s = await setup();
    expect(await s.queue.byKey("nope")).toBeUndefined();
  });
});
