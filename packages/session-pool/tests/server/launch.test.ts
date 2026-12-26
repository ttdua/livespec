import { afterEach, describe, expect, test } from "bun:test";
import {
  domainError,
  err,
  idOf,
  type Effort,
  type ModelRef,
  type ModelTier,
  type SessionDecisionRequest,
  type SessionId,
} from "@livespec/contracts";
import { decideSessionByRules, type SessionRulesInput } from "@livespec/decider";
import { decodeDeciderContext } from "@livespec/decider-system-one";
import type { OpenSessionRequest } from "../../src/server/deps.ts";
import { createBed, modelRef, ORIGIN, type Bed } from "../testing/index.ts";
import {
  CHANGE,
  enqueueOk,
  mainRequest,
  openIdle,
  openOk,
  scoutRequest,
  settled,
  stateOf,
  until,
} from "../testing/support.ts";

let bed: Bed;
afterEach(async () => {
  await bed.pool.dispose();
  await bed.dispose();
});

const idle = (id: Parameters<typeof stateOf>[1]) => async () => (await stateOf(bed, id)) === "idle";

describe("launch failure logs", () => {
  test("A launch that throws logs the error code, not the path", async () => {
    bed = await createBed();
    bed.skills.prepareSession = async () => {
      throw Object.assign(new Error("/home/u/x"), { code: "EACCES" });
    };
    const id = await openOk(bed, scoutRequest());
    await until(async () => (await stateOf(bed, id)) === "failed");
    expect(bed.logger.logs).toContainEqual({
      level: "warn",
      msg: "session launch threw",
      fields: { sessionId: id, error: "Error", code: "EACCES" },
    });
    expect(JSON.stringify(bed.logger.logs)).not.toContain("/home/u");
  });
});

describe("launch", () => {
  test("Decider picks the model", async () => {
    bed = await createBed({ models: [{ id: "model-a" }, { id: "model-b" }] });
    bed.decider.answerNext("session", {
      model: modelRef("model-b"),
      effort: "medium",
      reason: "fits",
    });
    const id = await openOk(bed, scoutRequest());
    await until(idle(id));
    expect(bed.port.requestOf(id)?.model).toEqual(modelRef("model-b"));
    expect(bed.port.requestOf(id)?.effort).toBe("medium");
    expect(bed.decider.requests).toHaveLength(1);
  });

  test("Launch request carries the brief and facts", async () => {
    bed = await createBed({ agent: { command: "goose" }, tier: "broad" });
    const brief = { kind: "implementer", title: "Do it" } as const;
    const id = await openOk(
      bed,
      scoutRequest({
        role: "implementer",
        brief,
        priority: "high",
        work: {
          kind: "implementer",
          difficulty: "medium",
          tags: [],
          files: ["a.ts", "b.ts"],
          fixRound: 1,
        },
      }),
    );
    await until(idle(id));
    expect(bed.decider.requests[0]).toMatchObject({
      brief,
      facts: { difficulty: "medium", files: ["a.ts", "b.ts"], fixRound: 1, priority: "high" },
    });
  });

  test("Attempt history is sent", async () => {
    bed = await createBed({ models: [{ id: "model-a" }], tier: "broad" });
    const id = await openOk(
      bed,
      scoutRequest({
        role: "implementer",
        work: { kind: "implementer", difficulty: "medium", tags: [], files: [], fixRound: 4 },
        attempt: 4,
        triedModels: [modelRef("model-a")],
      }),
    );
    await until(idle(id));
    expect(bed.decider.requests[0]).toMatchObject({
      attempt: 4,
      triedModels: [modelRef("model-a")],
    });
  });

  test("Launch without a brief", async () => {
    bed = await createBed({ models: [{ id: "model-a" }] });
    const id = await openOk(bed, scoutRequest());
    await until(idle(id));
    expect(bed.decider.requests[0]).not.toHaveProperty("brief");
  });

  test("Decision is linked to the session", async () => {
    bed = await createBed({
      models: [
        { id: "model-a", tier: "deep" },
        { id: "model-b", tier: "deep" },
      ],
    });
    bed.decider.answerNext("session", {
      model: modelRef("model-b"),
      effort: "medium",
      reason: "fits",
    });
    const id = await openOk(bed, mainRequest());
    await until(idle(id));
    const recorded = await bed.deciderStore.listDecisions(CHANGE);
    const decision = recorded.find((d) => d.kind === "session");
    expect(decision).toBeDefined();
    expect((await bed.repo.find(id))?.decisionId).toBe(decision?.id ?? "missing");
  });

  test("Every decider fails", async () => {
    bed = await createBed({ models: [{ id: "model-a" }] });
    bed.decider.stallNext("session");
    const id = await openOk(bed, scoutRequest());
    await until(idle(id));
    expect(bed.port.requestOf(id)?.model).toEqual(modelRef("model-a"));
  });

  test("No candidate keeps the session pending", async () => {
    bed = await createBed({ models: [] });
    const id = await openOk(bed, scoutRequest());
    await Bun.sleep(30);
    expect(await stateOf(bed, id)).toBe("pending");
    expect(bed.port.requestOf(id)).toBeUndefined();
    await bed.poolsRepo.saveModels([
      {
        ref: modelRef("model-a"),
        enabled: true,
        available: true,
        thinkingLevels: ["low", "high"],
        tier: "basic",
        scores: { backend: 0.9 },
        cost: { input: 1 },
      },
    ]);
    bed.pools.slots.release(id);
    bed.origin.set("http://127.0.0.1:9");
    await bed.pool.recover("http://127.0.0.1:9");
    await until(idle(id));
  });

  test("Empty tier keeps the session pending", async () => {
    bed = await createBed({
      models: [{ id: "model-a", tier: "frontier" }],
      settings: { frontier: true },
    });
    bed.decider.answerNext("session", {
      model: modelRef("model-a"),
      effort: "medium",
      reason: "deep",
      tier: "deep",
      tierProbabilities: { basic: 0, broad: 0, deep: 1, frontier: 0 },
      modelProbabilities: [1],
    });
    const id = await openOk(bed, scoutRequest());
    await Bun.sleep(50);
    expect(await stateOf(bed, id)).toBe("pending");
    expect(bed.port.requestOf(id)).toBeUndefined();
    const recorded = (await bed.deciderStore.listDecisions(CHANGE)).filter(
      (d) => d.kind === "session",
    );
    expect(recorded).toHaveLength(1);
    expect(recorded[0]?.tier?.requested).toBe("deep");
    expect(recorded[0]?.tier?.used).toBeUndefined();
  });

  test("Tier down setting reaches the decision on the decider path", async () => {
    bed = await createBed({
      models: [
        { id: "model-a", tier: "basic" },
        { id: "model-b", tier: "deep" },
      ],
      settings: { emptyTier: "down" },
    });
    bed.decider.answerNext("session", {
      model: modelRef("model-a"),
      effort: "medium",
      reason: "broad",
      tier: "broad",
      tierProbabilities: { basic: 0, broad: 0.7, deep: 0.3 },
      modelProbabilities: [0.5, 0.5],
    });
    const id = await openOk(bed, scoutRequest());
    await until(idle(id));
    expect(bed.port.requestOf(id)?.model).toEqual(modelRef("model-a"));
    const recorded = (await bed.deciderStore.listDecisions(CHANGE)).find(
      (d) => d.kind === "session",
    );
    expect(recorded?.tier?.rule).toBe("tier-down");
  });

  test("Tier down setting reaches the decision on the rules path", async () => {
    const seen: SessionRulesInput[] = [];
    bed = await createBed({
      models: [{ id: "model-a" }],
      settings: { emptyTier: "down" },
      sessionRules: (input) => {
        seen.push(input);
        return decideSessionByRules(input);
      },
    });
    bed.decider.stallNext("session");
    const id = await openOk(bed, scoutRequest());
    await until(idle(id));
    expect(seen.map((i) => i.emptyTier)).toEqual(["down"]);
  });

  test("Unreadable decider parameters fall back to the rules without a decision", async () => {
    bed = await createBed({ models: [{ id: "model-a" }] });
    bed.deciderStore.getTierParameters = async () => {
      throw new Error("corrupt tier parameters standard");
    };
    const id = await openOk(bed, scoutRequest());
    await until(idle(id));
    expect(bed.port.requestOf(id)?.model).toEqual(modelRef("model-a"));
    expect((await bed.repo.find(id))?.decisionId).toBeNull();
    expect(bed.decider.requests).toHaveLength(0);
  });

  test("Rules are not computed when the answer decides", async () => {
    let calls = 0;
    bed = await createBed({
      models: [{ id: "model-a" }],
      sessionRules: (input) => {
        calls++;
        return decideSessionByRules(input);
      },
    });
    bed.decider.answerNext("session", {
      model: modelRef("model-a"),
      effort: "medium",
      reason: "fits",
    });
    const id = await openOk(bed, scoutRequest());
    await until(idle(id));
    expect(calls).toBe(0);
  });

  test("Effort is clamped", async () => {
    bed = await createBed({
      models: [
        { id: "model-a", tier: "deep", levels: ["low", "medium", "high", "xhigh"] },
        { id: "model-b", levels: ["low", "medium"] },
      ],
    });
    bed.decider.answerNext("session", { model: modelRef("model-b"), effort: "high", reason: "x" });
    const clamped = await openOk(bed, mainRequest({ generation: 1 }));
    await until(idle(clamped));
    expect(bed.port.requestOf(clamped)?.effort).toBe("medium");
  });

  test("Each candidate carries its own efforts", async () => {
    bed = await createBed({
      models: [
        { id: "model-a", levels: ["low", "high"] },
        { id: "model-b", levels: ["medium", "xhigh"] },
      ],
    });
    const id = await openOk(bed, scoutRequest());
    await until(idle(id));
    const request = bed.decider.requests[0] as {
      candidates: { efforts?: readonly Effort[] }[];
      offeredEfforts: readonly Effort[];
    };
    expect(request.candidates.map((c) => c.efforts)).toEqual([
      ["low", "high"],
      ["medium", "xhigh"],
    ]);
    expect(request.offeredEfforts.toSorted()).toEqual(["high", "low", "medium", "xhigh"]);
  });

  test("Created and failed sessions publish events", async () => {
    bed = await createBed({ models: [{ id: "model-a" }] });
    bed.decider.answerNext("session", {
      model: modelRef("model-a"),
      effort: "medium",
      reason: "fits",
    });
    const first = await openOk(bed, scoutRequest());
    await until(idle(first));
    const created = bed.bus.published.filter((e) => e.type === "session.created");
    expect(created).toHaveLength(1);
    expect(created[0]?.type === "session.created" && created[0].payload).toMatchObject({
      sessionId: first,
      role: "scout",
      model: modelRef("model-a"),
      effort: "medium",
    });
    bed.port.create = async () => err(domainError("unavailable", "cannot start"));
    const second = await openOk(bed, scoutRequest({ taskId: "task-2" }));
    await until(async () => (await stateOf(bed, second)) === "failed");
    const ended = bed.bus.published.filter((e) => e.type === "session.ended");
    expect(ended.map((e) => JSON.stringify(e.payload))).toContain(
      JSON.stringify({ sessionId: second, reason: "failed" }),
    );
    expect(bed.deps.pools.slots.held()).toHaveLength(0);
  });

  test("Launch waits for the origin", async () => {
    bed = await createBed({ originSet: false });
    const id = await openOk(bed, scoutRequest());
    await Bun.sleep(30);
    expect(await stateOf(bed, id)).toBe("pending");
    bed.origin.set("http://127.0.0.1:1");
    await until(idle(id));
  });
});

describe("launch eligibility", () => {
  const agents = [
    { id: "goose", command: "goose" },
    { id: "claude-1", command: "claude-agent-acp" },
  ];
  const reviewer = () =>
    scoutRequest({ role: "reviewer", work: { kind: "reviewer", persona: "security" } });
  const warnings = async (id: Parameters<typeof stateOf>[1]) =>
    (await bed.pool.activity(id, { after: 0, limit: 50 })).filter((r) => r.kind === "warning");

  test("Unknown agent is not offered for a reviewer", async () => {
    bed = await createBed({ agents, tier: "broad" });
    const id = await openOk(bed, reviewer());
    await until(idle(id));
    const request = bed.decider.requests[0] as { candidates: { model: ModelRef }[] };
    expect(request.candidates.map((c) => c.model.agentId)).toEqual([idOf("agent", "claude-1")]);
    const rows = await warnings(id);
    expect(rows).toHaveLength(1);
    expect(rows[0]?.text).toContain("goose");
  });

  test("A pig-acp agent is not offered for a reviewer", async () => {
    bed = await createBed({
      agents: [...agents.slice(1), { id: "pig-1", command: "pig-acp" }],
      tier: "broad",
    });
    const id = await openOk(bed, reviewer());
    await until(idle(id));
    const request = bed.decider.requests[0] as { candidates: { model: ModelRef }[] };
    expect(request.candidates.map((c) => c.model.agentId)).toEqual([idOf("agent", "claude-1")]);
    const rows = await warnings(id);
    expect(rows).toHaveLength(1);
    expect(rows[0]?.text).toContain("pig-1");
    expect(rows[0]?.text).toContain("cannot run read-only roles");
  });

  test("Only unknown agents keep a reviewer pending", async () => {
    bed = await createBed({ agents: [agents[0]!], totalSessions: 1, tier: "broad" });
    const id = await openOk(bed, reviewer());
    await until(async () => (await warnings(id)).length === 1);
    expect(await stateOf(bed, id)).toBe("pending");
    await bed.pool.recover("http://127.0.0.1:4321");
    await Bun.sleep(50);
    expect(await stateOf(bed, id)).toBe("pending");
    expect(await warnings(id)).toHaveLength(1);
  });

  test("Unknown agent still serves writing roles", async () => {
    bed = await createBed({ agents: [agents[0]!], tier: "broad" });
    const id = await openOk(
      bed,
      scoutRequest({
        role: "implementer",
        work: { kind: "implementer", difficulty: "medium", tags: [], files: [], fixRound: 0 },
      }),
    );
    await until(idle(id));
    expect(bed.port.requestOf(id)?.model.agentId).toBe(idOf("agent", "goose"));
  });
});

describe("read-only sessions", () => {
  const REFUSAL = "the agent's state folder is too wide";
  const NO_NONO = { ok: false, reason: "nono is not installed" } as const;
  const reviewer = () =>
    scoutRequest({ role: "reviewer", work: { kind: "reviewer", persona: "security" } });
  const warnings = async (id: Parameters<typeof stateOf>[1]) =>
    (await bed.pool.activity(id, { after: 0, limit: 50 }))
      .filter((r) => r.kind === "warning")
      .map((r) => r.text);
  const removed = (id: Parameters<typeof stateOf>[1]) =>
    bed.scratch.calls.filter((c) => c.method === "remove" && c.id === id).length;
  const preparing = () => bed.scratch.calls.some((c) => c.method === "prepare");

  test("Host without a sandbox keeps a reviewer pending", async () => {
    bed = await createBed({ tier: "broad" });
    bed.sandbox.result = NO_NONO;
    const id = await openOk(bed, reviewer());
    await until(async () => (await warnings(id)).length === 1);
    await bed.pool.recover(ORIGIN);
    await until(() => bed.sandbox.checks === 2);
    expect(await stateOf(bed, id)).toBe("pending");
    expect(bed.decider.requests).toHaveLength(0);
    bed.sandbox.result = { ok: true };
    await bed.pool.recover(ORIGIN);
    await until(idle(id));
    expect(await warnings(id)).toEqual(["read-only roles cannot run here: nono is not installed"]);
  });

  test("Projects root below the temporary folder", async () => {
    bed = await createBed();
    bed.sandbox.refusal = "the projects lie in a temporary folder";
    const id = await openOk(bed, scoutRequest());
    await until(() => bed.bus.published.some((e) => e.type === "session.ended"));
    expect(await stateOf(bed, id)).toBe("failed");
    expect(await warnings(id)).toEqual([
      "read-only roles cannot run here: the projects lie in a temporary folder",
    ]);
    expect(bed.port.requestOf(id)).toBeUndefined();
  });

  test("A sandbox refusal at the start is shown in the session", async () => {
    bed = await createBed();
    bed.port.create = async () =>
      err(domainError("unavailable", REFUSAL, { sandboxRefusal: true }));
    const id = await openOk(bed, scoutRequest());
    await until(() => bed.bus.published.some((e) => e.type === "session.ended"));
    expect(await stateOf(bed, id)).toBe("failed");
    expect(await warnings(id)).toEqual([`read-only roles cannot run here: ${REFUSAL}`]);
  });

  test("Host without a sandbox still runs writing roles", async () => {
    bed = await createBed({ tier: "broad" });
    bed.sandbox.result = NO_NONO;
    const id = await openOk(
      bed,
      scoutRequest({
        role: "implementer",
        work: { kind: "implementer", difficulty: "medium", tags: [], files: [], fixRound: 0 },
      }),
    );
    await until(idle(id));
    expect(await warnings(id)).toEqual([]);
  });

  test("Folder that cannot be made", async () => {
    bed = await createBed({ tier: "broad" });
    bed.scratch.failure = domainError("scratch-failed", "the scratch folder could not be prepared");
    const id = await openOk(bed, reviewer());
    await until(() => bed.bus.published.some((e) => e.type === "session.ended"));
    expect(await stateOf(bed, id)).toBe("failed");
    const ended = bed.bus.published.filter((e) => e.type === "session.ended");
    expect(ended.map((e) => e.payload)).toEqual([{ sessionId: id, reason: "failed" }]);
    expect(await warnings(id)).toEqual([
      "session folder not ready: the scratch folder could not be prepared",
    ]);
    expect(bed.port.requestOf(id)).toBeUndefined();
    expect(bed.deps.pools.slots.held()).toHaveLength(0);
  });

  test("Stopped while the place is prepared", async () => {
    bed = await createBed({ tier: "broad" });
    const release = bed.scratch.hold("prepare");
    const id = await openOk(bed, reviewer());
    await until(preparing);
    const stopped = bed.pool.close(id);
    release();
    expect((await stopped).ok).toBe(true);
    expect(await stateOf(bed, id)).toBe("closed");
    expect(bed.port.requestOf(id)).toBeUndefined();
    expect(removed(id)).toBe(1);
    expect(bed.deps.pools.slots.held()).toHaveLength(0);
  });

  test("Replaced while the place is prepared", async () => {
    bed = await createBed({ tier: "broad" });
    const release = bed.scratch.hold("prepare");
    const id = await openOk(bed, reviewer());
    await until(preparing);
    const enqueue = bed.queue.enqueue.bind(bed.queue);
    const handedOff = Promise.withResolvers<void>();
    bed.queue.enqueue = async (input) => {
      const queued = await enqueue(input);
      handedOff.resolve();
      return queued;
    };
    const replacing = bed.pool.replace(id, 2);
    await handedOff.promise;
    release();
    const next = await replacing;
    if (!next.ok) throw new Error(next.error.code);
    await until(() => bed.port.requestOf(next.value) !== undefined);
    expect(bed.port.requestOf(id)).toBeUndefined();
    expect(await stateOf(bed, id)).toBe("closed");
    expect(removed(id)).toBe(1);
    expect(removed(next.value)).toBe(0);
  });

  test("Disposed while the place is prepared", async () => {
    bed = await createBed({ tier: "broad" });
    const release = bed.scratch.hold("prepare");
    const id = await openOk(bed, reviewer());
    await until(preparing);
    const disposing = bed.pool.dispose();
    release();
    await disposing;
    expect(await stateOf(bed, id)).toBe("starting");
    expect(bed.port.requestOf(id)).toBeUndefined();
    expect(removed(id)).toBe(0);
  });

  test("Folders that were not opened are named in one warning", async () => {
    const NOT_OPENED = "writable folders not opened: src (not-ignored), gen (link)";
    bed = await createBed({ tier: "broad" });
    bed.scratch.warnings = [NOT_OPENED];
    const id = await openOk(bed, reviewer());
    await until(idle(id));
    expect(await warnings(id)).toEqual([NOT_OPENED]);
  });

  test("Removed when the launch fails after the folder was made", async () => {
    bed = await createBed();
    bed.port.create = async () => err(domainError("unavailable", "cannot start"));
    const states: (string | undefined)[] = [];
    const remove = bed.scratch.remove.bind(bed.scratch);
    bed.scratch.remove = async (id) => {
      states.push(await stateOf(bed, id));
      await remove(id);
    };
    const id = await openOk(bed, scoutRequest());
    await until(() => removed(id) === 1);
    expect(states).toEqual(["failed"]);
  });

  test("Removed when the session ended while its agent was created", async () => {
    bed = await createBed();
    const create = bed.port.create.bind(bed.port);
    bed.port.create = async (r) => {
      await bed.repo.setState(r.sessionId, "closed");
      return create(r);
    };
    const id = await openOk(bed, scoutRequest());
    await until(() => removed(id) === 1);
    const agent = await bed.port.state(id);
    expect(agent.ok && agent.value).toBe("closed");
  });

  test("Removed when a throwing launch finds its session already ended", async () => {
    bed = await createBed();
    bed.port.create = async (r) => {
      await bed.repo.setState(r.sessionId, "closed");
      throw new Error("scripted failure");
    };
    const id = await openOk(bed, scoutRequest());
    await until(() => removed(id) === 1);
    expect(await stateOf(bed, id)).toBe("closed");
  });

  test("Kept while the failure of a launch is not stored", async () => {
    bed = await createBed();
    bed.port.create = async () => err(domainError("unavailable", "cannot start"));
    const setState = bed.repo.setState.bind(bed.repo);
    bed.repo.setState = async (id, state, patch) => {
      if (state === "failed") throw new Error("store down");
      await setState(id, state, patch);
    };
    const id = await openOk(bed, scoutRequest());
    await until(() => bed.logger.logs.some((l) => l.msg === "session launch failure not stored"));
    expect(removed(id)).toBe(0);
  });
});

describe("risk signals at launch", () => {
  const MIGRATION = "db/migrations/002_add.ts";
  const sent = () =>
    (bed.decider.requests as readonly SessionDecisionRequest[]).map((r) => ({
      signals: decodeDeciderContext(r.context).riskSignals,
      risky: r.facts?.risky,
    }));

  const answerSession = () =>
    bed.decider.answerNext("session", {
      model: modelRef("model-a"),
      effort: "medium",
      reason: "fits",
    });

  test("Launch sends the derived signal", async () => {
    bed = await createBed({ models: [{ id: "model-a" }], riskFiles: async () => [MIGRATION] });
    answerSession();
    const id = await openOk(bed, mainRequest());
    await until(idle(id));
    expect(sent()[0]).toEqual({ signals: ["migration"], risky: true });
  });

  test("Main session before a plan", async () => {
    bed = await createBed({ models: [{ id: "model-a" }], riskFiles: async () => [] });
    answerSession();
    const id = await openOk(bed, mainRequest());
    await until(idle(id));
    expect(sent()[0]?.signals).toEqual([]);
    expect(sent()[0]?.risky).not.toBe(true);
  });

  /** Launches a low-difficulty implementer on a model that fits it, the decider failing. */
  async function rulesLaunch(files: readonly string[]) {
    const results: ReturnType<typeof decideSessionByRules>[] = [];
    bed = await createBed({
      models: [],
      sessionRules: (input) => {
        const result = decideSessionByRules(input);
        results.push(result);
        return result;
      },
    });
    await bed.poolsRepo.saveModels([
      {
        ref: modelRef("model-a"),
        enabled: true,
        available: true,
        thinkingLevels: ["low", "medium", "high", "xhigh"],
        tier: "basic",
        scores: { backend: 0.9, data: 0.9, testing: 0.9, infrastructure: 0.9, frontend: 0.9 },
        cost: { input: 1, output: 4 },
      },
    ]);
    bed.decider.failNext("session", "unavailable");
    const id = await openOk(
      bed,
      scoutRequest({
        role: "implementer",
        work: { kind: "implementer", difficulty: "low", tags: [], files, fixRound: 0 },
      }),
    );
    await until(idle(id));
    const first = results[0];
    return { effort: (await bed.repo.find(id))?.effort, rule: first?.ok ? first.value : undefined };
  }

  test("Rules fallback sees the risk", async () => {
    const run = await rulesLaunch(["db/migrations/004.sql"]);
    expect(run.rule?.effortRule).toBe("risk-floor");
    expect(run.effort).toBe("high");
  });

  test("Rules fallback without a migration file is not floored", async () => {
    const run = await rulesLaunch(["src/a.ts"]);
    expect(run.rule?.effortRule).toBe("work");
    expect(run.effort).toBe("medium");
  });

  test("Failed unit read does not block", async () => {
    bed = await createBed({
      models: [{ id: "model-a" }],
      riskFiles: async () => {
        throw new Error("db down");
      },
    });
    answerSession();
    const id = await openOk(bed, mainRequest());
    await until(idle(id));
    expect(sent()[0]?.signals).toEqual([]);
    expect(bed.logger.logs.some((l) => l.level === "warn")).toBe(true);
  });
});

describe("reviewer independence setting", () => {
  const CLAUDE = [{ id: "agent-a", command: "claude-agent-acp" }];
  const reviewer = () =>
    scoutRequest({
      role: "reviewer",
      work: { kind: "reviewer", implementerModel: modelRef("model-a") },
    });
  const independenceSent = () =>
    (bed.decider.requests as readonly SessionDecisionRequest[]).map(
      (r) => decodeDeciderContext(r.context).reviewerIndependence,
    );

  test("Next decision uses the changed independence setting", async () => {
    bed = await createBed({
      agents: CLAUDE,
      tier: "broad",
      models: [{ id: "model-a" }, { id: "model-b" }],
      reviewerIndependence: false,
    });
    bed.decider.stallNext("session");
    const first = await openOk(bed, reviewer());
    await until(idle(first));
    const stored = (await bed.repo.find(first))?.model;
    bed.setReviewerIndependence(true);
    bed.decider.stallNext("session");
    const second = await openOk(bed, reviewer());
    await until(idle(second));
    expect(independenceSent()).toEqual([false, true]);
    expect((await bed.repo.find(first))?.model).toEqual(stored);
  });

  test("Failed setting read counts as off", async () => {
    bed = await createBed({
      agents: CLAUDE,
      tier: "broad",
      models: [{ id: "model-a" }],
      reviewerIndependence: async () => {
        throw new Error("settings unavailable");
      },
    });
    const id = await openOk(bed, reviewer());
    await until(idle(id));
    expect(independenceSent()).toEqual([false]);
    expect(
      bed.logger.logs.some((l) => l.level === "warn" && l.msg.includes("reviewer independence")),
    ).toBe(true);
  });

  test("Rules fallback honours the setting", async () => {
    const seen: SessionRulesInput[] = [];
    bed = await createBed({
      agents: CLAUDE,
      tier: "broad",
      models: [{ id: "model-a" }, { id: "model-b" }],
      reviewerIndependence: true,
      sessionRules: (input) => {
        seen.push(input);
        return decideSessionByRules(input);
      },
    });
    bed.decider.stallNext("session");
    const id = await openOk(bed, reviewer());
    await until(idle(id));
    expect(bed.port.requestOf(id)?.model).toEqual(modelRef("model-b"));
    expect(seen.map((i) => i.reviewerIndependence)).toEqual([true]);
  });
});

const implementerRequest = (
  fixRound: number,
  previousTier: ModelTier | undefined,
  over: Partial<OpenSessionRequest> = {},
) =>
  scoutRequest({
    role: "implementer",
    work: {
      kind: "implementer",
      difficulty: "medium",
      tags: [],
      files: [],
      fixRound,
      ...(previousTier === undefined ? {} : { previousTier }),
    },
    ...over,
  });

describe("round four candidates", () => {
  const sent = () => (bed.decider.requests as readonly SessionDecisionRequest[])[0];
  const sentModels = () => sent()?.candidates.map((c) => c.model.modelId);

  test("Decider sees higher tiers only", async () => {
    bed = await createBed({
      models: [
        { id: "model-basic", tier: "basic" },
        { id: "model-broad", tier: "broad" },
        { id: "model-deep", tier: "deep" },
      ],
    });
    const id = await openOk(bed, implementerRequest(4, "broad"));
    await until(idle(id));
    expect(sentModels()).toEqual(["model-deep"]);
    expect(sent()?.offeredEfforts).toEqual(["low", "medium", "high", "xhigh"]);
  });

  test("Without a previous tier every candidate is kept", async () => {
    bed = await createBed({
      models: [
        { id: "model-basic", tier: "basic" },
        { id: "model-broad", tier: "broad" },
        { id: "model-deep", tier: "deep" },
      ],
    });
    const id = await openOk(bed, implementerRequest(4, undefined));
    await until(idle(id));
    expect(sentModels()).toEqual(["model-basic", "model-broad", "model-deep"]);
  });

  test("Already at the highest tier", async () => {
    bed = await createBed({
      models: [
        { id: "model-broad", tier: "broad" },
        { id: "model-deep", tier: "deep" },
      ],
    });
    const id = await openOk(bed, implementerRequest(4, "deep"));
    await until(idle(id));
    expect(sentModels()).toEqual(["model-deep"]);
    expect(sent()?.offeredEfforts).toEqual(["xhigh"]);
    expect(sent()?.candidates.map((c) => c.efforts)).toEqual([["xhigh"]]);
  });

  test.each([
    ["up", "tier-up"],
    ["down", "tier-up"],
  ] as const)("Unusable tier answer stays inside the offer with %s", async (emptyTier, rule) => {
    bed = await createBed({
      settings: { emptyTier },
      models: [
        { id: "model-broad", tier: "broad" },
        { id: "model-deep", tier: "deep" },
      ],
    });
    bed.decider.answerNext("session", {
      model: modelRef("model-deep"),
      effort: "medium",
      reason: "broad",
      tier: "broad",
      tierProbabilities: { basic: 0, broad: 0.7, deep: 0.3 },
      modelProbabilities: [1],
    });
    const id = await openOk(bed, implementerRequest(4, "broad"));
    await until(idle(id));
    expect(bed.port.requestOf(id)?.model).toEqual(modelRef("model-deep"));
    const recorded = (await bed.deciderStore.listDecisions(CHANGE)).find(
      (d) => d.kind === "session",
    );
    expect(recorded?.tier?.requested).toBe("broad");
    expect(recorded?.tier?.rule).toBe(rule);
    expect(recorded?.failedEntries).toEqual([]);
  });

  test("A busy model below the offer does not hold a round four answer back", async () => {
    bed = await createBed({
      models: [
        { id: "model-broad", tier: "broad", sessionLimit: 1 },
        { id: "model-deep", tier: "deep" },
      ],
    });
    await busyOn("model-broad");
    bed.decider.answerNext("session", {
      model: modelRef("model-deep"),
      effort: "medium",
      reason: "broad",
      tier: "broad",
      modelProbabilities: [1],
    });
    const id = await openOk(bed, implementerRequest(4, "broad"));
    await until(idle(id));
    expect(bed.port.requestOf(id)?.model).toEqual(modelRef("model-deep"));
  });

  test("A decided effort stays inside the chosen model's offer", async () => {
    bed = await createBed({
      models: [
        { id: "model-a", tier: "deep" },
        { id: "model-b", tier: "deep", levels: ["low", "high"] },
      ],
    });
    bed.decider.answerNext("session", {
      model: modelRef("model-a"),
      effort: "low",
      reason: "fits",
    });
    const id = await openOk(bed, implementerRequest(4, "deep"));
    await until(idle(id));
    expect(bed.port.requestOf(id)?.model).toEqual(modelRef("model-a"));
    expect(bed.port.requestOf(id)?.effort).toBe("xhigh");
  });

  test("A model sharing no offered effort keeps its own", async () => {
    bed = await createBed({ models: [{ id: "model-a", tier: "deep", levels: ["low", "high"] }] });
    const id = await openOk(bed, implementerRequest(4, "deep"));
    await until(idle(id));
    expect(sent()?.candidates.map((c) => c.efforts)).toEqual([["low", "high"]]);
  });
});

describe("pinned launch", () => {
  const MODELS = [
    { id: "model-a", tier: "broad" },
    { id: "model-b", tier: "broad" },
  ] as const;
  const pinnedTo = (modelId: string, effort: Effort) =>
    implementerRequest(1, undefined, { pin: { model: modelRef(modelId), effort } });

  test("Pin is used", async () => {
    bed = await createBed({ models: MODELS });
    const id = await openOk(bed, pinnedTo("model-b", "high"));
    await until(idle(id));
    expect(bed.port.requestOf(id)?.model).toEqual(modelRef("model-b"));
    expect(bed.port.requestOf(id)?.effort).toBe("high");
    expect((await bed.repo.find(id))?.decisionId).toBeNull();
    expect(bed.decider.requests).toHaveLength(0);
  });

  test("A pinned effort is clamped to the pinned model", async () => {
    bed = await createBed({ models: MODELS });
    const id = await openOk(bed, pinnedTo("model-b", "max"));
    await until(idle(id));
    expect(bed.port.requestOf(id)?.model).toEqual(modelRef("model-b"));
    expect(bed.port.requestOf(id)?.effort).toBe("xhigh");
  });

  test("A reviewer pinned to an agent that cannot run read-only is not launched on it", async () => {
    bed = await createBed({
      agents: [
        { id: "goose", command: "goose" },
        { id: "claude-1", command: "claude-agent-acp" },
      ],
      tier: "broad",
    });
    const id = await openOk(
      bed,
      scoutRequest({
        role: "reviewer",
        work: { kind: "reviewer", persona: "security" },
        pin: { model: modelRef("model-a", idOf("agent", "goose")), effort: "high" },
      }),
    );
    await until(idle(id));
    expect(bed.port.requestOf(id)?.model).toEqual(modelRef("model-a", idOf("agent", "claude-1")));
    expect(bed.port.requestOf(id)?.effort).toBe("high");
  });

  test("Pinned model is gone", async () => {
    bed = await createBed({ models: MODELS });
    await bed.poolsRepo.saveModels([
      {
        ref: modelRef("model-b"),
        enabled: false,
        available: true,
        thinkingLevels: ["low", "max"],
        tier: "broad",
        scores: { backend: 0.9 },
        cost: { input: 1 },
      },
    ]);
    bed.decider.answerNext("session", {
      model: modelRef("model-a"),
      effort: "low",
      reason: "fits",
    });
    const id = await openOk(bed, pinnedTo("model-b", "max"));
    await until(idle(id));
    expect(bed.decider.requests).toHaveLength(1);
    expect(bed.port.requestOf(id)?.model).toEqual(modelRef("model-a"));
    expect(bed.port.requestOf(id)?.effort).toBe("xhigh");
  });

  test("A pin without a model leaves the model to the decider", async () => {
    bed = await createBed({
      models: [{ id: "model-a", tier: "deep", levels: ["low", "medium", "high", "xhigh", "max"] }],
    });
    bed.decider.answerNext("session", {
      model: modelRef("model-a"),
      effort: "low",
      reason: "fits",
    });
    const request = implementerRequest(4, "deep", { pin: { effort: "max" } });
    const id = await openOk(bed, request);
    await until(idle(id));
    expect(bed.decider.requests).toHaveLength(1);
    expect(bed.port.requestOf(id)?.effort).toBe("max");
  });

  test("A pinned effort also applies to the rules fallback", async () => {
    bed = await createBed({ models: [{ id: "model-a" }], tier: "broad" });
    bed.decider.stallNext("session");
    const id = await openOk(bed, implementerRequest(1, undefined, { pin: { effort: "low" } }));
    await until(idle(id));
    expect(bed.port.requestOf(id)?.effort).toBe("low");
  });
});

/** A running turn that holds the only slot of `modelId`. */
async function busyOn(modelId: string): Promise<SessionId> {
  const request = implementerRequest(1, undefined, {
    pin: { model: modelRef(modelId), effort: "high" },
    taskId: "task-busy",
  });
  const id = await openIdle(bed, request);
  await enqueueOk(bed, id, "instruction", "go");
  await until(async () => (await stateOf(bed, id)) === "running");
  return id;
}

/** Opens `request` and waits until a launch attempt of it has read the eligible models. */
async function openAttempted(request: OpenSessionRequest): Promise<SessionId> {
  const eligibleModels = bed.pools.eligibleModels.bind(bed.pools);
  let reads = 0;
  bed.deps.pools.eligibleModels = async (q) => {
    reads += 1;
    return eligibleModels(q);
  };
  const id = await openOk(bed, request);
  await until(() => reads > 0);
  await settled();
  return id;
}

describe("empty and busy tiers", () => {
  test("Missing tier does not stop a launch", async () => {
    bed = await createBed({
      models: [
        { id: "model-broad", tier: "broad" },
        { id: "model-deep", tier: "deep" },
      ],
    });
    bed.decider.stallNext("session");
    const id = await openOk(bed, scoutRequest());
    await until(idle(id));
    expect(bed.port.requestOf(id)?.model).toEqual(modelRef("model-broad"));
  });

  test("A busy tier named by the decider holds the launch", async () => {
    bed = await createBed({
      models: [
        { id: "model-basic", tier: "basic", sessionLimit: 1 },
        { id: "model-broad", tier: "broad" },
      ],
    });
    const busy = await busyOn("model-basic");
    bed.decider.answerNext("session", {
      model: modelRef("model-broad"),
      effort: "medium",
      reason: "basic",
      tier: "basic",
      modelProbabilities: [1],
    });
    const id = await openAttempted(scoutRequest());
    await until(async () => (await bed.deciderStore.listDecisions(CHANGE)).length > 0);
    await settled();
    expect(await stateOf(bed, id)).toBe("pending");
    const [recorded] = await bed.deciderStore.listDecisions(CHANGE);
    expect(recorded).toMatchObject({ kind: "session", tier: { requested: "basic" } });
    expect(recorded?.tier?.used).toBeUndefined();
    bed.decider.stallNext("session");
    bed.port.finishTurn(busy);
    await until(idle(id));
    expect(bed.port.requestOf(id)?.model).toEqual(modelRef("model-basic"));
  });

  test("Busy tier holds the launch", async () => {
    bed = await createBed({
      models: [
        { id: "model-basic", tier: "basic", sessionLimit: 1 },
        { id: "model-broad", tier: "broad" },
      ],
    });
    const busy = await busyOn("model-basic");
    bed.decider.stallNext("session");
    const id = await openAttempted(scoutRequest());
    await until(async () => (await bed.deciderStore.listDecisions(CHANGE)).length > 0);
    await settled();
    expect(await stateOf(bed, id)).toBe("pending");
    bed.decider.stallNext("session");
    bed.port.finishTurn(busy);
    await until(idle(id));
    expect(bed.port.requestOf(id)?.model).toEqual(modelRef("model-basic"));
  });
});

describe("busy model of the right tier", () => {
  const MODELS = [
    { id: "model-broad", tier: "broad" },
    { id: "model-deep", tier: "deep", sessionLimit: 1 },
  ] as const;

  test("Busy higher tier is waited for", async () => {
    bed = await createBed({ models: MODELS });
    const busy = await busyOn("model-deep");
    const id = await openAttempted(implementerRequest(4, "broad"));
    expect(await stateOf(bed, id)).toBe("pending");
    expect(bed.decider.requests).toHaveLength(0);
    bed.port.finishTurn(busy);
    await until(idle(id));
    expect(bed.port.requestOf(id)?.model).toEqual(modelRef("model-deep"));
  });

  test("The decider sees the free models of the offer", async () => {
    bed = await createBed({
      models: [...MODELS, { id: "model-deep-2", tier: "deep" }],
    });
    await busyOn("model-deep");
    const id = await openOk(bed, implementerRequest(4, "broad"));
    await until(idle(id));
    const request = bed.decider.requests[0] as SessionDecisionRequest;
    expect(request.candidates.map((c) => c.model.modelId)).toEqual(["model-deep-2"]);
  });

  test("Busy pinned model is waited for", async () => {
    bed = await createBed({ models: MODELS });
    const busy = await busyOn("model-deep");
    const pin = { model: modelRef("model-deep"), effort: "high" } as const;
    const id = await openAttempted(implementerRequest(1, undefined, { pin }));
    expect(await stateOf(bed, id)).toBe("pending");
    bed.port.finishTurn(busy);
    await until(idle(id));
    expect(bed.port.requestOf(id)?.model).toEqual(modelRef("model-deep"));
    expect(bed.decider.requests).toHaveLength(0);
  });

  test("Pinned model disabled while waiting", async () => {
    bed = await createBed({ models: MODELS, tier: "broad" });
    const busy = await busyOn("model-deep");
    const pin = { model: modelRef("model-deep"), effort: "high" } as const;
    const id = await openAttempted(implementerRequest(1, undefined, { pin }));
    expect(await stateOf(bed, id)).toBe("pending");
    const disabled = await bed.pools.editModel(modelRef("model-deep"), { enabled: false });
    expect(disabled.ok).toBe(true);
    bed.port.finishTurn(busy);
    await until(idle(id));
    expect(bed.decider.requests).toHaveLength(1);
    expect(bed.port.requestOf(id)?.model).toEqual(modelRef("model-broad"));
    expect(bed.port.requestOf(id)?.effort).toBe("high");
  });
});
