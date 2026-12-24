import { afterEach, describe, expect, test } from "bun:test";
import {
  domainError,
  err,
  idOf,
  ok,
  type Effort,
  type ModelTier,
  type SessionId,
} from "@livespec/contracts";
import { ScriptedAgentProbe } from "@livespec/model-pools/fakes";
import { createLaunchDecisions } from "../../src/server/launch-decisions.ts";
import {
  AGENT,
  createBed,
  modelRef,
  PROJECT,
  type Bed,
  type BedOptions,
} from "../testing/index.ts";
import {
  CHANGE,
  gate,
  implementerRequest,
  openOk,
  schedulerPass,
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

const idle = (id: SessionId) => async () => (await stateOf(bed, id)) === "idle";

/** Opens a scout and returns once a launch attempt of it is over. */
async function openWaiting(): Promise<SessionId> {
  const id = await openOk(bed, scoutRequest());
  await schedulerPass(bed);
  expect(await stateOf(bed, id)).toBe("pending");
  return id;
}

const event = () => ({ id: bed.ids.next("event"), occurredAt: bed.clock.now() });

const projectSettingsChanged = () =>
  bed.bus.publish([
    {
      ...event(),
      type: "project.settings-changed",
      projectId: PROJECT,
      payload: { version: 2, changed: ["frontier"] },
    },
  ]);

const appSettingsChanged = () =>
  bed.bus.publish([
    { ...event(), type: "app.settings-changed", payload: { version: 2, changed: ["sessions"] } },
  ]);

/** Counts the launches that read the eligible models from now on. */
function countEligibleReads(): () => number {
  const eligibleModels = bed.pools.eligibleModels.bind(bed.pools);
  let reads = 0;
  bed.deps.pools.eligibleModels = async (q) => {
    reads += 1;
    return eligibleModels(q);
  };
  return () => reads;
}

async function disable(modelId: string): Promise<void> {
  const edited = await bed.pools.editModel(modelRef(modelId), { enabled: false });
  expect(edited.ok).toBe(true);
}

async function enable(modelId: string): Promise<void> {
  const edited = await bed.pools.editModel(modelRef(modelId), { enabled: true });
  expect(edited.ok).toBe(true);
}

async function bedWithDisabledModel(): Promise<void> {
  bed = await createBed();
  await disable("model-a");
}

describe("waiting launches follow changes", () => {
  test("Enabled model starts the launch", async () => {
    await bedWithDisabledModel();
    const id = await openWaiting();
    await enable("model-a");
    await until(idle(id));
    expect(bed.port.requestOf(id)?.model).toEqual(modelRef("model-a"));
  });

  test("Ready agent starts the launch", async () => {
    const probe = new ScriptedAgentProbe({
      [AGENT]: ok({ models: [{ id: "model-a", thinkingLevels: ["low", "high"] }] }),
    });
    bed = await createBed({
      probe,
      agent: { lastCheck: { ok: false, at: new Date(0), code: "start-failed", message: "down" } },
    });
    const id = await openWaiting();
    const checked = await bed.pools.checkAgent(AGENT);
    expect(checked.ok).toBe(true);
    await until(idle(id));
  });

  test("Changed project setting starts the launch", async () => {
    bed = await createBed({ models: [{ id: "model-a", tier: "frontier" }] });
    const id = await openWaiting();
    bed.decider.answerNext("session", {
      model: modelRef("model-a"),
      effort: "medium",
      reason: "frontier",
      tier: "frontier",
    });
    bed.setSettings({ frontier: true });
    await projectSettingsChanged();
    await until(idle(id));
    expect(bed.port.requestOf(id)?.model).toEqual(modelRef("model-a"));
  });

  test("Publisher does not wait", async () => {
    await bedWithDisabledModel();
    const id = await openWaiting();
    const agentStart = gate();
    const create = bed.port.create.bind(bed.port);
    bed.deps.port.create = async (request) => {
      await agentStart.opened;
      return create(request);
    };
    await enable("model-a");
    await until(async () => (await stateOf(bed, id)) === "starting");
    agentStart.open();
    await until(idle(id));
  });

  test("Failed pass does not stop later ones", async () => {
    await bedWithDisabledModel();
    const id = await openWaiting();
    const listBySubject = bed.repo.listBySubject.bind(bed.repo);
    let failed = false;
    bed.repo.listBySubject = async (subject) => {
      if (failed) return listBySubject(subject);
      failed = true;
      throw new Error("no rows");
    };
    await schedulerPass(bed);
    expect(failed).toBe(true);
    await enable("model-a");
    await until(idle(id));
  });

  test("Raised session limit starts the launch", async () => {
    bed = await createBed({ totalSessions: 1 });
    const held = await bed.pools.slots.acquire({
      sessionId: idOf("session", "other"),
      model: modelRef("model-a"),
      role: "implementer",
      purpose: "work",
    });
    expect(held.ok).toBe(true);
    const id = await openWaiting();
    bed.setTotalSessions(2);
    await appSettingsChanged();
    await until(idle(id));
  });

  test("Orchestrator pool changes nothing", async () => {
    await bedWithDisabledModel();
    const id = await openWaiting();
    const reads = countEligibleReads();
    const poolsChanged = (scope: "orchestrator" | "worker") =>
      bed.bus.publish([{ ...event(), type: "pools.changed", payload: { scope } }]);
    await poolsChanged("orchestrator");
    await settled();
    expect(reads()).toBe(0);
    await poolsChanged("worker");
    await until(() => reads() === 1);
    expect(await stateOf(bed, id)).toBe("pending");
  });
});

const sessionDecisions = async () =>
  (await bed.deciderStore.listDecisions(CHANGE)).filter((d) => d.kind === "session");

/** A bed whose only model is `frontier`, so every scout decision ends with `no-candidate`. */
async function bedWithoutCandidate(): Promise<void> {
  bed = await createBed({
    models: [{ id: "model-a", tier: "frontier" }],
    settings: { frontier: true },
  });
}

async function editTier(tier: ModelTier): Promise<void> {
  const edited = await bed.pools.editModel(modelRef("model-a"), { tier });
  expect(edited.ok).toBe(true);
}

const tuned = (parameter: "tier-cuts" | "effort-cuts") =>
  bed.bus.publish([
    {
      ...event(),
      type: "decider.tuned",
      payload: { parameter, mode: "standard", cause: "user", line: "tuned" },
    },
  ]);

async function passes(count: number): Promise<void> {
  for (let i = 0; i < count; i += 1) await schedulerPass(bed);
}

/** Every rules call ends with `no-candidate`; returns how often they were called. */
function refusingRules(): { calls(): number; rules: NonNullable<BedOptions["sessionRules"]> } {
  let calls = 0;
  return {
    calls: () => calls,
    rules: () => {
      calls += 1;
      return err(domainError("no-candidate" as const, "none"));
    },
  };
}

describe("waiting launch asks once", () => {
  test("Unchanged candidates ask once", async () => {
    await bedWithoutCandidate();
    const id = await openWaiting();
    await passes(10);
    expect(await stateOf(bed, id)).toBe("pending");
    expect(bed.decider.requests).toHaveLength(1);
    expect(await sessionDecisions()).toHaveLength(1);
  });

  test("Changed candidates ask again", async () => {
    await bedWithoutCandidate();
    const id = await openWaiting();
    await editTier("deep");
    await until(idle(id));
    expect(bed.decider.requests).toHaveLength(2);
  });

  test("Changed cut points ask again", async () => {
    await bedWithoutCandidate();
    await openWaiting();
    await tuned("effort-cuts");
    await passes(2);
    expect(bed.decider.requests).toHaveLength(1);
    await tuned("tier-cuts");
    await passes(2);
    expect(bed.decider.requests).toHaveLength(2);
  });

  test("Temporary failure is asked again", async () => {
    const refusing = refusingRules();
    bed = await createBed({ sessionRules: refusing.rules });
    bed.deciderStore.getTierParameters = async () => {
      throw new Error("unreadable");
    };
    await openWaiting();
    const before = refusing.calls();
    await passes(1);
    expect(refusing.calls()).toBe(before + 1);
  });

  test("A tuning during the question asks again afterwards", async () => {
    await bedWithoutCandidate();
    const question = bed.holdSession();
    const id = await openOk(bed, scoutRequest());
    await question.reached;
    await tuned("tier-cuts");
    question.release();
    await until(() => bed.decider.requests.length === 2);
    await passes(2);
    expect(bed.decider.requests).toHaveLength(2);
    expect(await stateOf(bed, id)).toBe("pending");
  });

  test("A refusal is not kept for a closed session", async () => {
    const decisions = createLaunchDecisions();
    const id = idOf("session", "closed");
    decisions.keepRefusal(id, "inputs");
    expect(decisions.isRefused(id, "inputs")).toBe(true);
    expect(decisions.isRefused(id, "other")).toBe(false);
    decisions.forget(id);
    expect(decisions.isRefused(id, "inputs")).toBe(false);
  });

  test("A refusal reports no model once no model is busy", async () => {
    bed = await createBed({
      models: [
        { id: "model-a", tier: "frontier" },
        { id: "model-b", tier: "frontier", sessionLimit: 1 },
      ],
      settings: { frontier: true },
    });
    const blocked: string[] = [];
    bed.pool.onLaunchBlocked((_s, reason) => void blocked.push(reason));
    const held = await bed.pools.slots.acquire({
      sessionId: idOf("session", "other"),
      model: modelRef("model-b"),
      role: "implementer",
      purpose: "work",
    });
    expect(held.ok).toBe(true);
    await openWaiting();
    expect(blocked).toEqual([]);
    bed.pools.slots.release(idOf("session", "other"));
    await passes(1);
    expect(blocked).toEqual(["no-model"]);
  });
});

/** Refuses the first slot, so the launch waits with its decision; `refused` tells that it did. */
function refuseFirstSlot(): { refused(): boolean } {
  const acquire = bed.pools.slots.acquire.bind(bed.pools.slots);
  let refused = false;
  bed.deps.pools.slots.acquire = async (request) => {
    if (refused) return acquire(request);
    refused = true;
    return err(domainError("no-free-slot" as const, "no free slot"));
  };
  return { refused: () => refused };
}

/** A scout that was decided on `model-a` with `effort` and now waits for a slot. */
async function decidedAndWaiting(
  effort: Effort = "medium",
  levels?: readonly string[],
): Promise<SessionId> {
  bed = await createBed({
    models: [{ id: "model-a", ...(levels === undefined ? {} : { levels }) }, { id: "model-b" }],
  });
  bed.decider.answerNext("session", { model: modelRef("model-a"), effort, reason: "fits" });
  const slot = refuseFirstSlot();
  const id = await openOk(bed, scoutRequest());
  await until(slot.refused);
  return id;
}

async function offerOnly(modelId: string, thinkingLevels: readonly string[]): Promise<void> {
  const model = await bed.poolsRepo.findModel(modelRef(modelId));
  if (model === undefined) throw new Error(`no model ${modelId}`);
  await bed.poolsRepo.saveModels([{ ...model, thinkingLevels }]);
}

/** Adds a ready agent of the default profile with a copy of the first model. */
async function addAgentWithoutReadOnly(name: string): Promise<void> {
  const [agent] = await bed.poolsRepo.listAgents();
  const [model] = await bed.poolsRepo.listModels();
  if (agent === undefined || model === undefined) throw new Error("no agent or model");
  const id = idOf("agent", name);
  await bed.poolsRepo.insertAgent({ ...agent, id, command: name });
  await bed.poolsRepo.saveModels([{ ...model, ref: modelRef(model.ref.modelId, id) }]);
}

describe("waiting launch checks its model", () => {
  test("Decided model disabled while waiting", async () => {
    const id = await decidedAndWaiting();
    await disable("model-a");
    await until(idle(id));
    expect(bed.decider.requests).toHaveLength(2);
    expect(bed.port.requestOf(id)?.model).toEqual(modelRef("model-b"));
  });

  test("Decided model still eligible", async () => {
    const id = await decidedAndWaiting();
    await passes(1);
    await until(idle(id));
    expect(bed.decider.requests).toHaveLength(1);
    expect(bed.port.requestOf(id)?.model).toEqual(modelRef("model-a"));
  });

  test("Decided effort no longer offered", async () => {
    const id = await decidedAndWaiting("xhigh");
    await offerOnly("model-a", ["low", "medium", "high"]);
    await passes(1);
    await until(idle(id));
    expect(bed.decider.requests).toHaveLength(2);
  });

  test("A decided model that got busy is waited for", async () => {
    bed = await createBed({ models: [{ id: "model-a", sessionLimit: 1 }, { id: "model-b" }] });
    bed.decider.answerNext("session", {
      model: modelRef("model-a"),
      effort: "medium",
      reason: "fits",
    });
    const slot = refuseFirstSlot();
    const id = await openOk(bed, scoutRequest());
    await until(slot.refused);
    const other = idOf("session", "other");
    const held = await bed.pools.slots.acquire({
      sessionId: other,
      model: modelRef("model-a"),
      role: "implementer",
      purpose: "work",
    });
    expect(held.ok).toBe(true);
    await passes(1);
    expect(await stateOf(bed, id)).toBe("pending");
    expect(bed.decider.requests).toHaveLength(1);
    bed.pools.slots.release(other);
    await passes(1);
    await until(idle(id));
    expect(bed.port.requestOf(id)?.model).toEqual(modelRef("model-a"));
    expect(bed.decider.requests).toHaveLength(1);
  });

  test("A decided model that left the round four offer is decided again", async () => {
    bed = await createBed({
      models: [
        { id: "model-basic", tier: "basic" },
        { id: "model-broad", tier: "broad" },
        { id: "model-deep", tier: "deep" },
      ],
    });
    await disable("model-deep");
    const slot = refuseFirstSlot();
    const id = await openOk(
      bed,
      implementerRequest({
        work: {
          kind: "implementer",
          difficulty: "medium",
          tags: [],
          files: [],
          fixRound: 4,
          previousTier: "broad",
        },
      }),
    );
    await until(slot.refused);
    await enable("model-deep");
    await until(idle(id));
    expect(bed.decider.requests).toHaveLength(2);
    expect(bed.port.requestOf(id)?.model).toEqual(modelRef("model-deep"));
  });

  test("An agent left out while the launch waits is warned about once", async () => {
    bed = await createBed({ agents: [{ id: "claude-1", command: "claude-agent-acp" }] });
    let refusals = 0;
    bed.deps.pools.slots.acquire = async () => {
      refusals += 1;
      return err(domainError("no-free-slot" as const, "no free slot"));
    };
    const id = await openOk(
      bed,
      scoutRequest({ role: "reviewer", work: { kind: "reviewer", persona: "security" } }),
    );
    await until(() => refusals > 0);
    const warnings = async () =>
      (await bed.pool.activity(id, { after: 0, limit: 50 })).filter((r) => r.kind === "warning");
    expect(await warnings()).toHaveLength(0);
    await addAgentWithoutReadOnly("goose");
    await passes(1);
    const rows = await warnings();
    expect(rows).toHaveLength(1);
    expect(rows[0]?.text).toContain("goose");
    await passes(1);
    expect(await warnings()).toHaveLength(1);
    expect(bed.decider.requests).toHaveLength(1);
  });

  test("A model without an effort list keeps the decided effort", async () => {
    const id = await decidedAndWaiting("medium", []);
    await passes(1);
    await until(idle(id));
    expect(bed.decider.requests).toHaveLength(1);
    expect(bed.port.requestOf(id)?.effort).toBe("medium");
  });
});
