import { afterEach, describe, expect, test } from "bun:test";
import { domainError, err, idOf, type SessionId } from "@livespec/contracts";
import { createBed, PROJECT, type Bed } from "../testing/index.ts";
import { enqueueOk, mainRequest, openIdle, stateOf, until } from "../testing/support.ts";

let bed: Bed;
let releaseAgent: () => void = () => undefined;
afterEach(async () => {
  releaseAgent();
  await bed.pool.dispose();
  await bed.dispose();
});

/** A main session on a flagged model, so a milestone is never held, with its turn running. */
async function runningFlagged(): Promise<SessionId> {
  bed = await createBed({ tier: "deep", models: [{ id: "model-a", breaksCache: true }] });
  const id = await openIdle(bed, mainRequest());
  await enqueueOk(bed, id, "instruction", "start");
  await until(async () => (await stateOf(bed, id)) === "running");
  return id;
}

function background(s: SessionId, text: string) {
  return bed.pool.enqueue(
    s,
    { projectId: PROJECT, class: "answer", text, idempotencyKey: text },
    { kind: "answer", id: "a-1" },
    { delivery: "background" },
  );
}

describe("input delivery", () => {
  test("Input reaches a running session at its next step", async () => {
    bed = await createBed({ tier: "deep" });
    const id = await openIdle(bed, mainRequest());
    const first = await enqueueOk(bed, id, "instruction", "start");
    await until(async () => (await stateOf(bed, id)) === "running");
    const signal = await enqueueOk(bed, id, "signal", "also this");
    await until(() => bed.port.delivered(id).length === 2);
    expect(bed.port.delivered(id).map((d) => d.text)).toEqual(["start", "also this"]);
    bed.port.finishTurn(id);
    await until(async () => {
      const got = await bed.queue.get(signal.id);
      return got.ok && got.value.state === "read";
    });
    const head = await bed.queue.get(first.id);
    expect(head.ok && head.value.state).toBe("read");
  });

  test("Trigger is recorded with the Input", async () => {
    bed = await createBed({ tier: "deep" });
    const id = await openIdle(bed, mainRequest());
    const input = await enqueueOk(bed, id, "instruction", "chat", { kind: "chat", id: "chat:m-1" });
    const stored = await bed.repo.triggerOf(input.id);
    expect(stored?.trigger).toEqual({ kind: "chat", id: "chat:m-1" });
    expect(stored?.outcome).toBeNull();
  });

  test("A repeated enqueue stores a trigger the first one lacked", async () => {
    const id = await runningFlagged();
    const input = {
      projectId: PROJECT,
      class: "answer",
      text: "yes",
      idempotencyKey: "a",
    } as const;
    const first = await bed.queue.enqueue({ ...input, sessionId: id });
    if (!first.ok) throw new Error(first.error.code);
    const trigger = { kind: "answer", id: "a-1" } as const;
    expect((await bed.pool.enqueue(id, input, trigger)).ok).toBe(true);
    expect((await bed.repo.triggerOf(first.value.input.id))?.trigger).toEqual(trigger);
  });

  test("An Input for an unknown session is refused", async () => {
    bed = await createBed();
    const r = await bed.pool.enqueue("session-nope" as never, {
      projectId: "project-1" as never,
      class: "signal",
      text: "x",
      idempotencyKey: "k",
    });
    expect(!r.ok && r.error.code).toBe("session-not-found");
  });

  test("Hung agent does not hold a background enqueue", async () => {
    const id = await runningFlagged();
    const agent = Promise.withResolvers<void>();
    releaseAgent = () => agent.resolve();
    const deliver = bed.port.deliver.bind(bed.port);
    bed.port.deliver = async (s, input) => {
      await agent.promise;
      return deliver(s, input);
    };

    const r = await background(id, "approved");

    expect(r.ok).toBe(true);
    const stored = r.ok ? await bed.repo.triggerOf(r.value.id) : undefined;
    expect(stored?.trigger).toEqual({ kind: "answer", id: "a-1" });
  });

  test("Background Input is delivered once", async () => {
    bed = await createBed({ tier: "deep" });
    const id = await openIdle(bed, mainRequest());

    const r = await background(id, "approved");

    expect(r.ok).toBe(true);
    await until(() => bed.port.delivered(id).length === 1);
    bed.port.finishTurn(id);
    await until(async () => (await stateOf(bed, id)) === "idle");
    expect(bed.port.delivered(id).map((d) => d.text)).toEqual(["approved"]);
  });

  test("Failed background delivery is only logged", async () => {
    const id = await runningFlagged();
    bed.port.deliver = async () => err(domainError("unavailable", "no"));
    const failures = () => bed.logger.logs.filter((l) => l.msg === "input delivery failed");

    const r = await background(id, "approved");

    expect(r.ok).toBe(true);
    await until(() => failures().length === 1);
    expect(failures()).toEqual([
      {
        level: "warn",
        msg: "input delivery failed",
        fields: { sessionId: id, code: "unavailable" },
      },
    ]);
    const held = await bed.queue.list({ sessionId: id }, { states: ["queued"] });
    expect(held.map((i) => i.text)).toEqual(["approved"]);
  });

  test("Background enqueue refuses an unknown session", async () => {
    bed = await createBed();
    const unknown = idOf("session", "session-nope");

    const r = await background(unknown, "approved");

    expect(!r.ok && r.error.code).toBe("session-not-found");
    expect(await bed.queue.list({ sessionId: unknown })).toEqual([]);
  });
});
