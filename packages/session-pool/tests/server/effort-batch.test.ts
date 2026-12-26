import { afterEach, describe, expect, test } from "bun:test";
import { domainError, err, type EffortDecisionRequest, type SessionId } from "@livespec/contracts";
import { createBed, type Bed } from "../testing/index.ts";
import {
  enqueueOk,
  mainRequest,
  openIdle,
  scoutRequest,
  stateOf,
  until,
  USAGE,
} from "../testing/support.ts";

let bed: Bed;
afterEach(async () => {
  await bed.pool.dispose();
  await bed.dispose();
});

const answer = (effort: string) => bed.decider.answerNext("effort", { effort, reason: "trigger" });
const boundary = (id: SessionId, status: "completed" | "failed" = "completed") =>
  bed.port.emit(id, { kind: "tool-call", name: "t", status });
const asked = () => bed.decider.requests.length - 1;
const settle = () => Bun.sleep(40);
const textWarnings = () =>
  bed.logger.logs.filter((l) => l.msg === "trigger text not read, deciding without it");
const requestAt = (n: number) => bed.decider.requests[n] as { requestId: string; context: string };

async function running(models: Parameters<typeof createBed>[0] = {}): Promise<SessionId> {
  bed = await createBed({ tier: "deep", ...models });
  bed.decider.answerNext("session", {
    model: { agentId: "agent-a", modelId: "model-a" },
    effort: "medium",
    reason: "fits",
  });
  const id = await openIdle(bed, mainRequest());
  await enqueueOk(bed, id, "instruction", "work");
  await until(async () => (await stateOf(bed, id)) === "running");
  return id;
}

const chat = (id: SessionId, text: string, key: string) =>
  enqueueOk(bed, id, "instruction", text, { kind: "chat", id: key });

const sentRequest = () => bed.decider.requests[1] as EffortDecisionRequest;
const sentTurns = () => (sentRequest().timeline?.events ?? []).filter((e) => e.type === "turn");

describe("effort batch", () => {
  test("a changed effort is published with the session's state", async () => {
    const id = await running();
    const seen: unknown[] = [];
    bed.bus.subscribe("session.state-changed", async (e) => {
      seen.push([e.payload.state, (await bed.pool.session(id))?.effort]);
    });
    answer("high");
    await chat(id, "harder now", "chat:a");
    boundary(id);
    await until(async () => (await bed.pool.session(id))?.effort === "high");
    await until(() => seen.length > 0);
    expect(seen).toEqual([["running", "high"]]);
  });

  test("Repeated tool failures reach the next re-decision", async () => {
    const id = await running();
    for (let i = 0; i < 5; i++) boundary(id, "failed");
    boundary(id);
    bed.port.finishTurn(id, USAGE);
    await until(async () => (await stateOf(bed, id)) === "idle");
    answer("high");
    await chat(id, "any news?", "chat:a");
    await until(async () => (await stateOf(bed, id)) === "running");
    boundary(id);
    await until(() => asked() === 1);
    expect(sentTurns()).toContainEqual(
      expect.objectContaining({
        state: "completed",
        toolCalls: 6,
        failedToolCalls: 5,
      }),
    );
  });

  test("The failure that leads to the decision is counted", async () => {
    const id = await running();
    boundary(id, "failed");
    boundary(id, "failed");
    await until(async () => (await bed.repo.lastTurn(id))?.failedToolCalls === 2);
    answer("high");
    await chat(id, "look", "chat:a");
    const save = bed.repo.saveTurn.bind(bed.repo);
    let release: () => void = () => undefined;
    const held = new Promise<void>((resolve) => (release = resolve));
    bed.repo.saveTurn = async (sid, turn) => {
      await held;
      await save(sid, turn);
    };
    boundary(id, "failed");
    await settle();
    release();
    await until(() => asked() === 1);
    expect(sentTurns()).toEqual([
      expect.objectContaining({ state: "running", toolCalls: 3, failedToolCalls: 3 }),
    ]);
  });

  test("Tool data and agent text are not sent", async () => {
    const id = await running();
    bed.port.emit(id, { kind: "message", text: "agent-text-marker" });
    bed.port.emit(id, { kind: "warning", message: "disk almost full" });
    bed.port.emit(id, {
      kind: "permission",
      tool: "rm -rf build",
      toolKind: "execute",
      decision: "denied",
      reason: "role-read-only",
    });
    answer("high");
    await chat(id, "look", "chat:a");
    bed.port.emit(id, {
      kind: "tool-call",
      name: "curl -H 'X-Key: abc' https://example.com",
      status: "failed",
      output: "tool-output-marker",
      diffs: [{ path: "/w/diff-path-marker", oldText: "old-marker", newText: "new-marker" }],
    });
    await until(() => asked() === 1);
    expect(sentTurns()).toEqual([expect.objectContaining({ toolCalls: 1, failedToolCalls: 1 })]);
    expect(Object.keys(sentTurns()[0]!).toSorted()).toEqual([
      "at",
      "failedToolCalls",
      "state",
      "toolCalls",
      "type",
    ]);
    const sent = JSON.stringify(sentRequest());
    expect(sent).not.toContain("agent-text-marker");
    expect(sent).not.toContain("curl");
    expect(sent).not.toContain("disk almost full");
    expect(sent).not.toContain("rm -rf build");
    expect(sent).not.toMatch(/tool-output-marker|diff-path-marker|old-marker|new-marker/);
  });

  test("Chat trigger is delivered at once and decided at the step boundary", async () => {
    const id = await running();
    answer("high");
    await chat(id, "look at this", "chat:m-1");
    await until(() => bed.port.delivered(id).length === 2);
    expect(asked()).toBe(0);
    boundary(id);
    await until(async () => (await bed.repo.find(id))?.effort === "high");
    expect(asked()).toBe(1);
    expect(requestAt(1).context).toContain("look at this");
    expect(await stateOf(bed, id)).toBe("running");
  });

  test("Triggers of one step make one request", async () => {
    const id = await running();
    answer("high");
    await chat(id, "one", "chat:a");
    await enqueueOk(bed, id, "signal", "two", { kind: "ci-failed", id: "ci:b" });
    await enqueueOk(bed, id, "signal", "three", { kind: "review-comment", id: "rc:c" });
    boundary(id);
    await until(async () => (await bed.repo.find(id))?.effort === "high");
    expect(asked()).toBe(1);
    expect(requestAt(1).requestId).toBe(`session:${id}:effort:chat:a,ci:b,rc:c`);
  });

  test("Triggers during a running decision wait for the next boundary", async () => {
    const id = await running();
    const release = bed.holdEffort();
    answer("high");
    await chat(id, "first", "chat:a");
    boundary(id);
    await settle();
    await enqueueOk(bed, id, "signal", "later", { kind: "ci-failed", id: "ci:b" });
    boundary(id);
    await settle();
    release();
    await until(async () => (await bed.repo.find(id))?.effort === "high");
    expect(asked()).toBe(1);
    answer("high");
    boundary(id);
    await until(() => asked() === 2);
    expect(requestAt(2).context).toContain("later");
    expect(requestAt(2).context).not.toContain("first");
  });

  test("Chat message never asks", async () => {
    const id = await running();
    await enqueueOk(bed, id, "instruction", "plain");
    boundary(id);
    await settle();
    expect(asked()).toBe(0);
  });

  test("a message update is not a boundary", async () => {
    const id = await running();
    await chat(id, "x", "chat:a");
    bed.port.emit(id, { kind: "message", text: "thinking" });
    await settle();
    expect(asked()).toBe(0);
  });

  test("a started tool call is not a boundary", async () => {
    const id = await running();
    await chat(id, "x", "chat:a");
    bed.port.emit(id, { kind: "tool-call", name: "t", status: "started" });
    await settle();
    expect(asked()).toBe(0);
  });

  test("a failed tool call is a boundary", async () => {
    const id = await running();
    answer("high");
    await chat(id, "x", "chat:a");
    boundary(id, "failed");
    await until(() => asked() === 1);
  });

  test("two completes in one step make one request", async () => {
    const id = await running();
    const release = bed.holdEffort();
    answer("high");
    await chat(id, "x", "chat:a");
    boundary(id);
    boundary(id);
    await settle();
    release();
    await until(async () => (await bed.repo.find(id))?.effort === "high");
    await settle();
    expect(asked()).toBe(1);
  });

  test("turn-ended while a batch runs makes no second request", async () => {
    const id = await running();
    const release = bed.holdEffort();
    answer("high");
    await chat(id, "x", "chat:a");
    boundary(id);
    await settle();
    bed.port.finishTurn(id, USAGE);
    await settle();
    release();
    await until(async () => (await bed.repo.find(id))?.effort === "high");
    expect(asked()).toBe(1);
  });

  test("A turn end the state machine refuses decides nothing", async () => {
    const id = await running();
    const release = bed.holdEffort();
    answer("high");
    await chat(id, "first", "chat:a");
    boundary(id);
    await settle();
    await enqueueOk(bed, id, "signal", "later", { kind: "ci-failed", id: "ci:b" });
    bed.port.finishTurn(id, USAGE);
    await until(async () => (await stateOf(bed, id)) === "idle");
    release();
    await until(async () => (await bed.repo.find(id))?.effort === "high");
    expect(asked()).toBe(1);
    bed.port.emit(id, { kind: "turn-ended", reason: "completed", usage: USAGE });
    await settle();
    expect(asked()).toBe(1);
    expect(await stateOf(bed, id)).toBe("idle");
  });

  test("Idle session decides at the first boundary of its turn", async () => {
    bed = await createBed({ tier: "deep" });
    bed.decider.answerNext("session", {
      model: { agentId: "agent-a", modelId: "model-a" },
      effort: "medium",
      reason: "fits",
    });
    const id = await openIdle(bed, mainRequest());
    answer("high");
    await chat(id, "wake", "chat:w");
    await until(async () => (await stateOf(bed, id)) === "running");
    expect(asked()).toBe(0);
    boundary(id);
    await until(async () => (await bed.repo.find(id))?.effort === "high");
  });

  test("Failed batch keeps the effort", async () => {
    const id = await running();
    bed.decider.failNext("effort", "unavailable");
    const input = await chat(id, "x", "chat:a");
    boundary(id);
    await until(async () => (await bed.repo.triggerOf(input.id))?.outcome === "kept");
    expect((await bed.repo.find(id))?.effort).toBe("medium");
    boundary(id);
    await settle();
    expect(asked()).toBe(1);
  });

  test("Subagent triggers are settled as kept", async () => {
    bed = await createBed({});
    const id = await openIdle(bed, scoutRequest());
    await enqueueOk(bed, id, "instruction", "go");
    await until(async () => (await stateOf(bed, id)) === "running");
    const input = await chat(id, "x", "chat:a");
    boundary(id);
    await until(async () => (await bed.repo.triggerOf(input.id))?.outcome === "kept");
    expect(asked()).toBe(0);
  });

  test("Flagged model triggers are settled as kept", async () => {
    const id = await running({ models: [{ id: "model-a", breaksCache: true }] });
    const input = await chat(id, "x", "chat:a");
    boundary(id);
    await until(async () => (await bed.repo.triggerOf(input.id))?.outcome === "kept");
    expect(asked()).toBe(0);
  });

  test("Repeated trigger id makes no request", async () => {
    const id = await running();
    answer("high");
    const first = await enqueueOk(bed, id, "signal", "r1", { kind: "review-comment", id: "rc-1" });
    boundary(id);
    await until(async () => (await bed.repo.triggerOf(first.id))?.outcome === "changed");
    const second = await enqueueOk(bed, id, "signal", "r1 again", {
      kind: "review-comment",
      id: "rc-1",
    });
    boundary(id);
    await until(async () => (await bed.repo.triggerOf(second.id))?.outcome !== null);
    expect(asked()).toBe(1);
    expect((await bed.repo.triggerOf(second.id))?.decisionId).toBe(
      (await bed.repo.triggerOf(first.id))?.decisionId ?? "missing",
    );
  });

  test("A turn end decides triggers although an unreachable milestone row is open", async () => {
    const id = await running();
    answer("high");
    await enqueueOk(bed, id, "instruction", "gate", { kind: "gate", id: "g-gone" });
    const input = await chat(id, "x", "chat:a");
    const list = bed.deps.queue.list;
    bed.deps.queue.list = async (scope, opts) =>
      (await list(scope, opts)).filter((i) => i.id === input.id);
    bed.port.finishTurn(id, USAGE);
    await until(async () => (await bed.repo.triggerOf(input.id))?.outcome === "changed");
    expect((await bed.repo.find(id))?.effort).toBe("high");
  });

  test("A repeated trigger id never re-applies the recorded level", async () => {
    const id = await running();
    answer("high");
    const first = await enqueueOk(bed, id, "signal", "r1", { kind: "review-comment", id: "rc-1" });
    boundary(id);
    await until(async () => (await bed.repo.triggerOf(first.id))?.outcome === "changed");
    await bed.repo.setEffort(id, "low");
    let sets = 0;
    const setEffort = bed.port.setEffort.bind(bed.port);
    bed.port.setEffort = async (sid, effort) => {
      sets += 1;
      return setEffort(sid, effort);
    };
    const second = await enqueueOk(bed, id, "signal", "again", {
      kind: "review-comment",
      id: "rc-1",
    });
    boundary(id);
    await until(async () => (await bed.repo.triggerOf(second.id))?.outcome !== null);
    expect((await bed.repo.triggerOf(second.id))?.outcome).toBe("kept");
    expect((await bed.repo.find(id))?.effort).toBe("low");
    expect(sets).toBe(0);
  });

  test("Duplicate trigger ids in one step settle with one decision", async () => {
    const id = await running();
    answer("high");
    const a = await enqueueOk(bed, id, "signal", "r", { kind: "review-comment", id: "rc-d" });
    const b = await enqueueOk(bed, id, "signal", "r again", { kind: "review-comment", id: "rc-d" });
    boundary(id);
    await until(async () => (await bed.repo.triggerOf(b.id))?.outcome !== null);
    const [ta, tb] = [await bed.repo.triggerOf(a.id), await bed.repo.triggerOf(b.id)];
    expect(ta?.outcome).toBe("changed");
    expect(tb?.decisionId).toBe(ta?.decisionId ?? "missing");
    expect(asked()).toBe(1);
  });

  test("Same effort sends nothing", async () => {
    const id = await running();
    answer("medium");
    const input = await chat(id, "x", "chat:a");
    boundary(id);
    await until(async () => (await bed.repo.triggerOf(input.id))?.outcome === "kept");
    const rows = await bed.pool.activity(id, { after: 0, limit: 10 });
    expect(rows.filter((r) => r.kind === "effort")).toHaveLength(0);
  });

  test("batch result after close is dropped", async () => {
    const id = await running();
    const release = bed.holdEffort();
    answer("high");
    const input = await chat(id, "x", "chat:a");
    boundary(id);
    await settle();
    await bed.pool.close(id);
    release();
    await settle();
    expect((await bed.repo.find(id))?.effort).toBe("medium");
    expect((await bed.repo.triggerOf(input.id))?.outcome).toBeNull();
  });

  test("Input read fails", async () => {
    const id = await running();
    answer("high");
    const input = await chat(id, "vanishing", "chat:a");
    const get = bed.deps.queue.get;
    bed.deps.queue.get = async (inputId) => {
      if (inputId === input.id) throw new Error("gone");
      return get(inputId);
    };
    boundary(id);
    await until(async () => (await bed.repo.triggerOf(input.id))?.outcome === "changed");
    expect(requestAt(1).context).not.toContain("vanishing");
    expect(textWarnings()).toEqual([
      {
        level: "warn",
        msg: "trigger text not read, deciding without it",
        fields: { sessionId: id, inputId: input.id, error: "Error" },
      },
    ]);
  });

  test("an Input that no longer exists is not a failed read", async () => {
    const id = await running();
    answer("high");
    const input = await chat(id, "vanishing", "chat:a");
    const get = bed.deps.queue.get;
    bed.deps.queue.get = async (inputId) =>
      inputId === input.id ? err(domainError("input-not-found", "gone")) : get(inputId);
    boundary(id);
    await until(async () => (await bed.repo.triggerOf(input.id))?.outcome === "changed");
    expect(requestAt(1).context).not.toContain("vanishing");
    expect(textWarnings()).toEqual([]);
  });
});
