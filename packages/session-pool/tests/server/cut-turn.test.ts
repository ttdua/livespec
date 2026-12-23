import { afterEach, describe, expect, test } from "bun:test";
import { domainError, err, type SessionId } from "@livespec/contracts";
import type { OpenSessionRequest } from "../../src/server/deps.ts";
import { createBed, ORIGIN, PROJECT, type Bed } from "../testing/index.ts";
import {
  endedReasons,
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
  const tiers = { main: "deep", verifier: "basic", scout: "basic" } as const;
  const tier = request.role in tiers ? tiers[request.role as keyof typeof tiers] : "broad";
  const bed = await createBed({ tier });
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

const verifierRequest = () => scoutRequest({ role: "verifier", work: { kind: "verifier" } });

/**
 * A restarted app that dies during its recovery, at the enqueue or at the state write that follows
 * it: that step throws and no session state is written from then on.
 */
async function diedRecovering(first: Bed, at: "enqueue" | "state write"): Promise<Bed> {
  const next = await restartBed(first);
  beds.push(next);
  const setState = next.repo.setState.bind(next.repo);
  let dead = false;
  const die = async (): Promise<never> => {
    dead = true;
    throw new Error("app died");
  };
  next.repo.setState = async (...args) =>
    dead || at === "state write" ? die() : setState(...args);
  if (at === "enqueue") next.queue.enqueue = die;
  await next.pool.recover(ORIGIN);
  next.repo.setState = setState;
  return next;
}

describe("continue after a cut turn", () => {
  for (const [role, request] of [
    ["implementer", implementerRequest()],
    ["reviewer", reviewerRequest()],
    ["verifier", verifierRequest()],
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

  test("A scout session gets no signal", async () => {
    const { bed, id } = await cutTurn(scoutRequest());
    const next = await recovered(bed);
    await settled();
    expect(await stateOf(next, id)).toBe("idle");
    expect(await continuations(next, id)).toEqual([]);
  });

  for (const [at, queuedBefore] of [
    ["enqueue", 0],
    ["state write", 1],
  ] as const) {
    test(`A recovery that dies at the ${at} still sends one signal`, async () => {
      const { bed, id } = await cutTurn(implementerRequest());
      const died = await diedRecovering(bed, at);
      expect(await continuations(died, id)).toHaveLength(queuedBefore);
      const next = await recovered(died);
      await until(async () => (await stateOf(next, id)) === "running");
      const sent = await continuations(next, id);
      expect(sent).toHaveLength(1);
      expect(next.port.delivered(id).map((d) => d.inputId)).toEqual([sent[0]!.id]);
    });

    test(`A main session gets no signal when a recovery dies at the ${at}`, async () => {
      const { bed, id } = await cutTurn(mainRequest());
      const next = await recovered(await diedRecovering(bed, at));
      await settled();
      expect(await continuations(next, id)).toEqual([]);
    });
  }

  test("A signal that cannot be queued fails the session instead of leaving it idle", async () => {
    const { bed, id } = await cutTurn(implementerRequest());
    const next = await restartBed(bed);
    beds.push(next);
    next.queue.enqueue = async () => err(domainError("invalid-input", "refused"));
    await next.pool.recover(ORIGIN);
    expect(await stateOf(next, id)).toBe("failed");
    expect(endedReasons(next, id)).toEqual(["failed"]);
  });

  test("A main session gets no signal", async () => {
    const { bed, id } = await cutTurn(mainRequest());
    const next = await recovered(bed);
    await settled();
    expect(await stateOf(next, id)).toBe("idle");
    expect(await continuations(next, id)).toEqual([]);
  });
});
