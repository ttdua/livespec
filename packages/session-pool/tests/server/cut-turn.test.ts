import { afterEach, describe, expect, test } from "bun:test";
import type { SessionId } from "@livespec/contracts";
import type { OpenSessionRequest } from "../../src/server/deps.ts";
import { createBed, ORIGIN, PROJECT, type Bed } from "../testing/index.ts";
import {
  enqueueOk,
  implementerRequest,
  mainRequest,
  openIdle,
  restartBed,
  scoutRequest,
  settled,
  stateOf,
  until,
} from "../testing/support.ts";

const beds: Bed[] = [];
afterEach(async () => {
  for (const b of beds.splice(0).toReversed()) {
    await b.pool.dispose();
    await b.dispose();
  }
});

/** A session whose turn runs with every Input read. */
async function cutTurn(request: OpenSessionRequest): Promise<{ bed: Bed; id: SessionId }> {
  const bed = await createBed({ tier: request.role === "main" ? "deep" : "broad" });
  beds.push(bed);
  const id = await openIdle(bed, request);
  await enqueueOk(bed, id, "instruction", "go");
  await until(async () => (await stateOf(bed, id)) === "running");
  await until(async () => (await read(bed, id)).length === 1);
  return { bed, id };
}

const read = (bed: Bed, id: SessionId) => bed.queue.list({ sessionId: id }, { states: ["read"] });

async function recovered(first: Bed): Promise<Bed> {
  const next = await restartBed(first);
  beds.push(next);
  await next.pool.recover(ORIGIN);
  return next;
}

const continuations = async (bed: Bed, id: SessionId) =>
  (await bed.queue.list({ sessionId: id })).filter((i) =>
    i.idempotencyKey.startsWith(`session:${id}:continue:`),
  );

const reviewerRequest = () =>
  scoutRequest({ role: "reviewer", work: { kind: "reviewer", persona: "security" } });

describe("continue after a cut turn", () => {
  for (const [role, request] of [
    ["implementer", implementerRequest()],
    ["reviewer", reviewerRequest()],
  ] as const) {
    test(`Cut turn continues (${role})`, async () => {
      const { bed, id } = await cutTurn(request);
      const next = await recovered(bed);
      await until(async () => (await stateOf(next, id)) === "running");
      const sent = await continuations(next, id);
      expect(sent.map((i) => [i.class, i.idempotencyKey])).toEqual([
        ["signal", `session:${id}:continue:0`],
      ]);
      expect(sent[0]?.text).toContain("Continue your task");
      expect(next.port.delivered(id).map((d) => d.inputId)).toEqual([sent[0]!.id]);
    });
  }

  test("A second cut turn gets its own signal", async () => {
    const { bed, id } = await cutTurn(implementerRequest());
    const next = await recovered(bed);
    await until(async () => (await read(next, id)).length === 2);
    const again = await recovered(next);
    await until(async () => (await read(again, id)).length === 3);
    expect((await continuations(again, id)).map((i) => i.idempotencyKey)).toEqual([
      `session:${id}:continue:0`,
      `session:${id}:continue:1`,
    ]);
  });

  test("A queued Input that wakes it replaces the signal", async () => {
    const { bed, id } = await cutTurn(implementerRequest());
    await bed.queue.enqueue({
      projectId: PROJECT,
      sessionId: id,
      class: "instruction",
      text: "queued",
      idempotencyKey: "queued-1",
    });
    const next = await recovered(bed);
    await until(() => next.port.delivered(id).length === 1);
    expect(await continuations(next, id)).toEqual([]);
  });

  test("Idle session is left alone", async () => {
    const bed = await createBed({ tier: "broad" });
    beds.push(bed);
    const id = await openIdle(bed, implementerRequest());
    const next = await recovered(bed);
    await settled();
    expect(await stateOf(next, id)).toBe("idle");
    expect(await continuations(next, id)).toEqual([]);
  });

  test("A main session gets no signal", async () => {
    const { bed, id } = await cutTurn(mainRequest());
    const next = await recovered(bed);
    await settled();
    expect(await stateOf(next, id)).toBe("idle");
    expect(await continuations(next, id)).toEqual([]);
  });
});
