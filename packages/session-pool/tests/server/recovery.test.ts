import { afterEach, describe, expect, test } from "bun:test";
import { domainError, err, type SessionId } from "@livespec/contracts";
import { ScriptedAgentSession } from "@livespec/contracts/fakes";
import { createBed, ORIGIN, PROJECT, type Bed } from "../testing/index.ts";
import {
  CHANGE,
  enqueueOk,
  mainRequest,
  openIdle,
  openOk,
  scoutRequest,
  stateOf,
  tokenOf,
  until,
} from "../testing/support.ts";

const beds: Bed[] = [];
afterEach(async () => {
  for (const b of beds.splice(0).toReversed()) {
    await b.pool.dispose();
    await b.dispose();
  }
});

/** A restart: a second pool over the same store; `fresh` swaps in a new agent port. */
async function restart(first: Bed, fresh: boolean): Promise<Bed> {
  await first.pool.dispose();
  // A killed agent process: the scripted session ends, nobody listens any more.
  for (const s of await first.repo.listLive()) await first.port.close(s.id);
  const port = fresh ? new ScriptedAgentSession() : first.port;
  const next = await createBed({ continueFrom: { ...first.shared, port }, originSet: false });
  beds.push(next);
  return next;
}

async function started(): Promise<{ bed: Bed; id: SessionId }> {
  const bed = await createBed({ tier: "deep" });
  beds.push(bed);
  const id = await openIdle(bed, mainRequest());
  return { bed, id };
}

describe("recovery", () => {
  test("Restart delivers unread Inputs once", async () => {
    const { bed, id } = await started();
    const oldToken = tokenOf(bed, id);
    await enqueueOk(bed, id, "instruction", "first, read");
    await until(async () => (await stateOf(bed, id)) === "running");
    // Steered into the running turn: delivered, not read yet.
    await enqueueOk(bed, id, "instruction", "delivered unread");
    await until(() => bed.port.delivered(id).length === 2);
    // Queued behind the running turn without going through the pool: stays queued.
    await bed.queue.enqueue({
      projectId: PROJECT,
      sessionId: id,
      class: "instruction",
      text: "queued",
      idempotencyKey: "queued-1",
    });
    const next = await restart(bed, true);
    await next.pool.recover(ORIGIN);
    await until(() => next.port.delivered(id).length === 2);
    expect(next.port.delivered(id).map((d) => d.text)).toEqual(["delivered unread", "queued"]);
    expect(await next.queue.list({ sessionId: id }, { states: ["read"] })).toHaveLength(2);
    expect(next.port.requestOf(id)?.preamble).toBeUndefined();
    expect(next.tokens.resolve(oldToken)).toBeUndefined();
    expect(next.tokens.resolve(tokenOf(next, id))?.sessionId).toBe(id);
    await Bun.sleep(30);
    expect(next.port.delivered(id)).toHaveLength(2);
  });

  test("A restart resumes on the stored decision without asking the decider", async () => {
    const { bed, id } = await started();
    const stored = await bed.repo.find(id);
    const asked = bed.decider.requests.length;
    const next = await restart(bed, true);
    await next.pool.recover(ORIGIN);
    await until(async () => (await stateOf(next, id)) === "idle");
    expect(next.decider.requests).toHaveLength(asked);
    expect((await next.repo.find(id))?.decisionId).toBe(stored?.decisionId ?? "missing");
    expect(stored?.decisionId).not.toBeNull();
  });

  test("Pending session keeps its pack after a restart", async () => {
    const bed = await createBed({ tier: "deep", originSet: false });
    beds.push(bed);
    const pack = { versionId: "v1", phaseId: "build" };
    const id = await openOk(bed, mainRequest({ pack }));
    const next = await restart(bed, true);
    await next.pool.recover(ORIGIN);
    await until(async () => (await stateOf(next, id)) === "idle");
    expect(next.skills.requests).toEqual([expect.objectContaining({ sessionId: id, pack })]);
  });

  test("Failed resume keeps Inputs", async () => {
    const { bed, id } = await started();
    await enqueueOk(bed, id, "instruction", "go");
    await until(async () => (await stateOf(bed, id)) === "running");
    await enqueueOk(bed, id, "instruction", "unread");
    await until(() => bed.port.delivered(id).length === 2);
    const next = await restart(bed, true);
    next.port.resume = async () => err(domainError("unavailable", "agent says no"));
    await next.pool.recover(ORIGIN);
    await until(async () => (await stateOf(next, id)) === "failed");
    expect(
      next.bus.published.some((e) => e.type === "session.ended" && e.payload.reason === "failed"),
    ).toBe(true);
    const unread = await next.queue.list({ sessionId: id }, { states: ["queued", "delivered"] });
    expect(unread).toHaveLength(1);
  });

  test("Pending sessions wait for slots again", async () => {
    const bed = await createBed({ originSet: false });
    beds.push(bed);
    const id = await openOk(bed, scoutRequest());
    const next = await restart(bed, true);
    await next.pool.recover(ORIGIN);
    await until(async () => (await stateOf(next, id)) === "idle");
  });

  test("Starting sessions are failed and opened again", async () => {
    const bed = await createBed({ tier: "deep" });
    beds.push(bed);
    const id = await openIdle(bed, mainRequest());
    await bed.repo.setState(id, "starting");
    const next = await restart(bed, true);
    await next.pool.recover(ORIGIN);
    await until(async () => (await stateOf(next, id)) === "failed");
    const views = await next.pool.listSessions({ changeId: CHANGE });
    await until(async () => {
      const all = await next.pool.listSessions({
        changeId: CHANGE,
      });
      return all.length === 2 && all.some((v) => v.id !== id && v.state === "idle");
    });
    expect(views.length).toBeGreaterThanOrEqual(1);
  });

  test("Successor stored before the starting session fails", async () => {
    const bed = await createBed();
    beds.push(bed);
    const id = await openIdle(bed, scoutRequest({ taskId: "t-1" }));
    await bed.repo.setState(id, "starting");
    await bed.queue.enqueue({
      projectId: PROJECT,
      sessionId: id,
      class: "instruction",
      text: "the scout task",
      idempotencyKey: "task-1",
    });
    const next = await restart(bed, true);
    const seen: string[][] = [];
    next.bus.subscribe("session.ended", async () => {
      const all = await next.repo.listBySubject({ kind: "change", id: CHANGE });
      seen.push(all.filter((s) => s.taskId === "t-1").map((s) => s.state));
    });
    await next.pool.recover(ORIGIN);
    await until(() => seen.length > 0);
    expect(seen[0]?.toSorted()).toEqual(["failed", "pending"]);
    const all = await next.repo.listBySubject({ kind: "change", id: CHANGE });
    const successor = all.find((s) => s.id !== id);
    const held = await next.queue.list(
      { sessionId: successor?.id ?? id },
      { states: ["queued", "delivered", "read"] },
    );
    expect(held.map((i) => i.text)).toContain("the scout task");
  });

  test("Starting session fails without a successor", async () => {
    const bed = await createBed();
    beds.push(bed);
    const id = await openIdle(bed, scoutRequest({ taskId: "t-1" }));
    await bed.repo.setState(id, "starting");
    const next = await restart(bed, true);
    next.repo.insert = async () => {
      throw new Error("store down");
    };
    await next.pool.recover(ORIGIN);
    await until(async () => (await stateOf(next, id)) === "failed");
    expect(
      next.bus.published.some((e) => e.type === "session.ended" && e.payload.reason === "failed"),
    ).toBe(true);
  });

  test("Successor of a failed session keeps the brief", async () => {
    const bed = await createBed({ tier: "deep" });
    beds.push(bed);
    const brief = { kind: "change-main", name: "Billing" } as const;
    const id = await openIdle(bed, mainRequest({ brief }));
    await bed.repo.setState(id, "starting");
    const next = await restart(bed, true);
    await next.pool.recover(ORIGIN);
    await until(
      async () => (await next.repo.listBySubject({ kind: "change", id: CHANGE })).length === 2,
    );
    const all = await next.repo.listBySubject({ kind: "change", id: CHANGE });
    expect(all.find((s) => s.id !== id)?.brief).toEqual(brief);
  });

  test("dispose during start", async () => {
    const bed = await createBed({ tier: "deep" });
    beds.push(bed);
    let release: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const create = bed.port.create.bind(bed.port);
    bed.port.create = async (req) => {
      await gate;
      return create(req);
    };
    const id = await openOk(bed, mainRequest());
    await until(async () => (await stateOf(bed, id)) === "starting");
    const disposing = bed.pool.dispose();
    release();
    await disposing;
    expect(await stateOf(bed, id)).toBe("starting");
    const next = await restart(bed, true);
    await next.pool.recover(ORIGIN);
    await until(async () => {
      const all = await next.pool.listSessions({
        changeId: CHANGE,
      });
      return all.some((v) => v.state === "idle");
    });
    expect(await stateOf(next, id)).toBe("failed");
  });

  test("Updates after dispose do not fail the session", async () => {
    const { bed, id } = await started();
    await enqueueOk(bed, id, "instruction", "go");
    await until(async () => (await stateOf(bed, id)) === "running");
    await bed.pool.dispose();
    bed.port.emit(id, {
      kind: "turn-ended",
      reason: "failed",
      usage: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
    });
    bed.port.emit(id, { kind: "exited", code: 137 });
    await Bun.sleep(30);
    expect(await stateOf(bed, id)).toBe("running");
    expect(bed.bus.published.some((e) => e.type === "session.ended")).toBe(false);
    const next = await restart(bed, false);
    await next.pool.recover(ORIGIN);
    await until(async () => (await stateOf(next, id)) !== "running");
    expect(await stateOf(next, id)).toBe("idle");
  });

  test("Undecided trigger after a restart", async () => {
    const { bed, id } = await started();
    await enqueueOk(bed, id, "instruction", "go");
    await until(async () => (await stateOf(bed, id)) === "running");
    const input = await enqueueOk(bed, id, "instruction", "ci broke", {
      kind: "ci-failed",
      id: "ci:1",
    });
    expect((await bed.repo.triggerOf(input.id))?.outcome).toBeNull();
    const next = await restart(bed, true);
    await next.pool.recover(ORIGIN);
    await until(() => next.port.delivered(id).length === 1);
    const before = (await next.repo.find(id))?.effort;
    const target = before === "xhigh" ? "low" : "xhigh";
    next.decider.answerNext("effort", { effort: target, reason: "ci" });
    next.port.emit(id, { kind: "tool-call", name: "t", status: "completed" });
    await until(async () => (await next.repo.triggerOf(input.id))?.outcome === "changed");
    expect((await next.repo.find(id))?.effort).toBe(target);
  });

  test("Milestone enqueued before the resume keeps its effort decision", async () => {
    const bed = await createBed({ tier: "deep" });
    beds.push(bed);
    bed.decider.answerNext("session", {
      model: { agentId: "agent-a", modelId: "model-a" },
      effort: "medium",
      reason: "fits",
    });
    const id = await openIdle(bed, mainRequest());
    const next = await restart(bed, true);
    const asked = next.decider.requests.length;
    next.decider.answerNext("effort", { effort: "high", reason: "answer" });

    const input = await enqueueOk(next, id, "answer", "approved", { kind: "answer", id: "a-1" });

    await Bun.sleep(30);
    expect((await next.repo.triggerOf(input.id))?.outcome).toBeNull();
    expect(next.decider.requests).toHaveLength(asked);
    await next.pool.recover(ORIGIN);
    await until(() => next.port.delivered(id).length === 1);
    expect(next.decider.requests).toHaveLength(asked + 1);
    expect((await next.repo.triggerOf(input.id))?.outcome).toBe("changed");
    expect((await next.repo.find(id))?.effort).toBe("high");
    expect(next.port.delivered(id).map((d) => d.text)).toEqual(["approved"]);
  });
});
