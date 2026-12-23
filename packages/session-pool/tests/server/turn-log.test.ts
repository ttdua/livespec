import { afterEach, describe, expect, test } from "bun:test";
import type { EffortDecisionRequest, SessionId } from "@livespec/contracts";
import { ScriptedAgentSession } from "@livespec/contracts/fakes";
import { createBed, ORIGIN, type Bed, type BedOptions } from "../testing/index.ts";
import {
  CHANGE,
  enqueueOk,
  mainRequest,
  openIdle,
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

async function makeBed(options: BedOptions = {}): Promise<Bed> {
  const bed = await createBed({
    tier: "deep",
    sqlite: true,
    knownSecrets: ["forge-1"],
    ...options,
  });
  beds.push(bed);
  return bed;
}

const turnsOf = (bed: Bed, id: SessionId) =>
  bed.store.db
    .selectFrom("session_turns")
    .selectAll()
    .where("session_id", "=", id)
    .orderBy("seq")
    .execute();

const turnWarnings = (bed: Bed) => bed.logger.logs.filter((l) => l.msg === "turn not recorded");

async function start(bed: Bed, id: SessionId, text: string): Promise<void> {
  await enqueueOk(bed, id, "instruction", text);
  await until(async () => (await stateOf(bed, id)) === "running");
}

async function running(bed: Bed): Promise<SessionId> {
  const id = await openIdle(bed, mainRequest());
  await start(bed, id, "work");
  return id;
}

function answerSession(bed: Bed): void {
  bed.decider.answerNext("session", {
    model: { agentId: "agent-a", modelId: "model-a" },
    effort: "medium",
    reason: "fits",
  });
}

/** Sends a `chat` trigger into the running turn and returns the effort request its boundary makes. */
async function decideEffort(bed: Bed, id: SessionId): Promise<EffortDecisionRequest> {
  const before = bed.decider.requests.length;
  bed.decider.answerNext("effort", { effort: "high", reason: "trigger" });
  await enqueueOk(bed, id, "instruction", "look", { kind: "chat", id: "chat:m-1" });
  call(bed, id, "completed");
  await until(async () => (await bed.repo.find(id))?.effort === "high");
  return bed.decider.requests[before] as EffortDecisionRequest;
}

const serversWith = (value: string) => ({
  mcpServers: [
    {
      transport: "stdio" as const,
      name: "docs",
      command: "docs",
      args: [],
      env: { TOKEN: value },
    },
  ],
  tools: [],
  excludeTools: [],
  skipped: [],
});

const call = (bed: Bed, id: SessionId, status: "completed" | "failed" = "failed") =>
  bed.port.emit(id, { kind: "tool-call", name: "t", status });

const turnIs = (bed: Bed, id: SessionId, seq: number, state: string) =>
  until(async () => (await turnsOf(bed, id))[seq - 1]?.state === state);

/** Makes `target[name]` reject on its first call only. */
function rejectOnce<T extends object>(target: T, name: keyof T): void {
  const original: unknown = target[name];
  let thrown = false;
  Object.assign(target, {
    [name]: async (...args: unknown[]) => {
      if (!thrown) {
        thrown = true;
        throw new TypeError("s3cret");
      }
      return (original as (...a: unknown[]) => unknown).apply(target, args);
    },
  });
}

/** A restart: a second pool over the same store and a new agent port. */
async function restart(first: Bed): Promise<Bed> {
  await first.pool.dispose();
  for (const s of await first.repo.listLive()) await first.port.close(s.id);
  const next = await createBed({
    continueFrom: { ...first.shared, port: new ScriptedAgentSession() },
    originSet: false,
  });
  beds.push(next);
  return next;
}

describe("turn log", () => {
  test("Turn end reason is kept", async () => {
    const bed = await makeBed();
    const id = await running(bed);
    await bed.port.interrupt(id);
    await until(async () => (await stateOf(bed, id)) === "idle");
    await start(bed, id, "again");
    bed.port.emit(id, {
      kind: "turn-ended",
      reason: "failed",
      usage: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
    });
    await turnIs(bed, id, 2, "failed");
    expect((await turnsOf(bed, id)).map((t) => [t.seq, t.state])).toEqual([
      [1, "interrupted"],
      [2, "failed"],
    ]);
  });

  test("Update outside a turn is not recorded", async () => {
    const bed = await makeBed();
    const id = await openIdle(bed, mainRequest());
    bed.port.emit(id, { kind: "message", text: "hello" });
    call(bed, id);
    await until(async () => (await bed.pool.activity(id, { after: 0, limit: 10 })).length === 2);
    expect(await turnsOf(bed, id)).toEqual([]);
  });

  test("Known secrets are masked", async () => {
    const bed = await makeBed();
    bed.mcp.plan = {
      mcpServers: [
        { transport: "stdio", name: "docs", command: "docs", args: [], env: { TOKEN: "s3cret" } },
        {
          transport: "http",
          name: "sentry",
          url: "https://s.example.com",
          headers: { Authorization: "Bearer h3ader" },
        },
      ],
      tools: [],
      excludeTools: [],
      skipped: [],
    };
    const id = await running(bed);
    const token = tokenOf(bed, id);
    bed.port.emit(id, { kind: "message", text: `Saw s3cret, h3ader, ${token}, forge-1.` });
    bed.port.finishTurn(id);
    await turnIs(bed, id, 1, "completed");
    expect((await turnsOf(bed, id))[0]?.report).toBe("Saw ***, ***, ***, ***.");
  });

  test("Report is not logged or recorded", async () => {
    const bed = await makeBed();
    answerSession(bed);
    const id = await running(bed);
    bed.port.emit(id, { kind: "message", text: "report-marker" });
    bed.port.finishTurn(id);
    await turnIs(bed, id, 1, "completed");
    await until(async () => (await stateOf(bed, id)) === "idle");
    await start(bed, id, "two");
    const request = await decideEffort(bed, id);
    expect(JSON.stringify(request)).toContain("report-marker");
    const decisions = await bed.deciderStore.listDecisions(CHANGE);
    expect(decisions.length).toBeGreaterThan(1);
    expect(JSON.stringify([bed.logger.logs, bed.tracer.spans, decisions])).not.toContain(
      "report-marker",
    );
  });

  test("Secret of an earlier run stays masked", async () => {
    const first = await makeBed();
    first.mcp.plan = serversWith("old-value");
    answerSession(first);
    const id = await running(first);
    first.port.emit(id, { kind: "message", text: "Using old-value here." });
    first.port.finishTurn(id);
    await turnIs(first, id, 1, "completed");
    await until(async () => (await stateOf(first, id)) === "idle");
    const next = await restart(first);
    next.mcp.plan = serversWith("new-value");
    await next.pool.recover(ORIGIN);
    await until(async () => (await stateOf(next, id)) === "idle");
    await start(next, id, "two");
    next.port.emit(id, { kind: "message", text: "Using new-value now." });
    next.port.emit(id, { kind: "tool-call", name: "t", status: "started" });
    const sent = JSON.stringify(await decideEffort(next, id));
    expect(sent).toContain("Using *** here.");
    expect(sent).toContain("Using *** now.");
    expect(sent).not.toContain("old-value");
    expect(sent).not.toContain("new-value");
  });

  test("A token format unknown to the application is not stored", async () => {
    const bed = await makeBed();
    const id = await running(bed);
    const token = `ghp_${"a".repeat(36)}`;
    bed.port.emit(id, { kind: "message", text: `Pushed with ${token} today.` });
    bed.port.finishTurn(id);
    await turnIs(bed, id, 1, "completed");
    const report = (await turnsOf(bed, id))[0]?.report;
    expect(report).toContain("Pushed with");
    expect(report).not.toContain(token);
  });

  test("Turns survive a restart", async () => {
    const bed = await makeBed();
    const id = await running(bed);
    for (let i = 0; i < 4; i++) call(bed, id);
    bed.port.finishTurn(id);
    await turnIs(bed, id, 1, "completed");
    await until(async () => (await stateOf(bed, id)) === "idle");
    await start(bed, id, "two");
    call(bed, id);
    await until(async () => (await turnsOf(bed, id))[1]?.failed_tool_calls === 1);
    const [first, second] = await turnsOf(bed, id);
    bed.clock.advance(60_000);
    const next = await restart(bed);
    await next.pool.recover(ORIGIN);
    await turnIs(next, id, 2, "interrupted");
    await until(async () => (await stateOf(next, id)) === "idle");
    await start(next, id, "three");
    await turnIs(next, id, 3, "running");
    expect(await turnsOf(next, id)).toEqual([
      first!,
      { ...second!, state: "interrupted" },
      expect.objectContaining({ seq: 3, state: "running" }),
    ]);
    expect(first).toMatchObject({ failed_tool_calls: 4 });
  });

  test("A turn that cannot be stored", async () => {
    const bed = await makeBed();
    bed.decider.answerNext("session", {
      model: { agentId: "agent-a", modelId: "model-a" },
      effort: "medium",
      reason: "fits",
    });
    const id = await running(bed);
    await until(async () => (await turnsOf(bed, id)).length === 1);
    bed.repo.saveTurn = async () => {
      throw new TypeError("s3cret");
    };
    bed.decider.answerNext("effort", { effort: "high", reason: "trigger" });
    await enqueueOk(bed, id, "instruction", "look", { kind: "chat", id: "chat:m-1" });
    await until(() => bed.port.delivered(id).length === 2);
    call(bed, id, "completed");
    await until(async () => (await bed.repo.find(id))?.effort === "high");
    expect(turnWarnings(bed)).toEqual([
      { level: "warn", msg: "turn not recorded", fields: { sessionId: id, error: "TypeError" } },
    ]);
    expect(JSON.stringify(bed.logger.logs)).not.toContain("s3cret");
    const rows = await bed.pool.activity(id, { after: 0, limit: 20 });
    expect(rows.some((r) => r.kind === "tool-call")).toBe(true);
  });

  test("A failed save is repaired by the next change", async () => {
    const bed = await makeBed();
    rejectOnce(bed.repo, "saveTurn");
    const id = await running(bed);
    call(bed, id);
    await until(async () => (await turnsOf(bed, id)).length === 1);
    expect(await turnsOf(bed, id)).toEqual([
      expect.objectContaining({
        seq: 1,
        state: "running",
        tool_calls: 1,
        failed_tool_calls: 1,
      }),
    ]);
  });

  test("A failed interruption at recovery is repaired", async () => {
    const bed = await makeBed();
    const id = await running(bed);
    await turnIs(bed, id, 1, "running");
    const next = await restart(bed);
    rejectOnce(next.repo, "interruptRunningTurns");
    await next.pool.recover(ORIGIN);
    await until(() => turnWarnings(next).length === 1);
    await until(async () => (await stateOf(next, id)) === "idle");
    await start(next, id, "two");
    await turnIs(next, id, 2, "running");
    expect((await turnsOf(next, id)).map((t) => t.state)).toEqual(["interrupted", "running"]);
    expect(turnWarnings(next)).toHaveLength(1);
  });

  test("A turn without a number is not recorded", async () => {
    const bed = await makeBed();
    rejectOnce(bed.repo, "lastTurn");
    const id = await running(bed);
    await until(() => turnWarnings(bed).length === 1);
    call(bed, id);
    await until(async () => (await bed.pool.activity(id, { after: 0, limit: 10 })).length === 1);
    expect(await turnsOf(bed, id)).toEqual([]);
  });
});
