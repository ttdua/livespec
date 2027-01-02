import { afterEach, describe, expect, test } from "bun:test";
import { idOf, isRecord, type ChangeId } from "@livespec/contracts";
import type { ExitIssue, Flow } from "../../src/domain/change.ts";
import type { ReturnOutcome } from "../../src/server/changes-service.ts";
import { createChangesService } from "../../src/server/changes-service.ts";
import type { ChangeUnits } from "../../src/server/ports.ts";
import { sqliteChangeRepositories } from "../../src/store/index.ts";
import { FakeChangeUnits, FakeSpecDeltas } from "../fakes/ports.ts";
import {
  AGENT_FLOW,
  P1,
  PIN_V2,
  codeOf,
  create,
  moveTo,
  must,
  phaseOf,
  present,
  rowOf,
  setupChanges,
  started,
  type Harness,
} from "./test-support.ts";

let current: Harness | undefined;
const setup = async (options?: Parameters<typeof setupChanges>[0]) =>
  (current = await setupChanges(options));
afterEach(() => current?.dispose());

const isExitIssue = (v: unknown): v is ExitIssue =>
  isRecord(v) &&
  typeof v.source === "string" &&
  typeof v.code === "string" &&
  typeof v.message === "string";

const finding = (n: number, severity = "minor"): ExitIssue => ({
  source: "review-findings",
  code: "open-finding",
  message: `finding ${n} is open (${severity})`,
  subject: `F${n}`,
});

const issuesOf = (r: { ok: boolean; error?: { details?: Record<string, unknown> } }) => {
  const issues = r.error?.details?.issues ?? [];
  if (!Array.isArray(issues)) throw new Error("expected issues to be a list");
  return issues.filter(isExitIssue);
};

const statusOf = async (h: Harness, id: ChangeId) => (await rowOf(h, id)).status;

async function returnTo(h: Harness, id: ChangeId, phaseId: string, extra = {}) {
  return h.service.returnToPhase(id, { phaseId, reason: `back to ${phaseId}`, ...extra }, "agent");
}

const moved = (r: ReturnOutcome) => {
  if (r.kind !== "moved") throw new Error(`expected a move, got ${r.kind}`);
  return r.change;
};

async function merge(h: Harness, id: ChangeId, sha = "abc") {
  await moveTo(h, id, "ship");
  h.gates.approve(id, "ship", 1);
  return must(await h.service.recordMerge(id, sha));
}

describe("One change type", () => {
  test("A change without a spec delta and one with a delta share the flow", async () => {
    const h = await setup();
    const plain = await started(h, "plain");
    const withDelta = await started(h, "with-delta");
    h.deltas.add(withDelta.id);
    expect(phaseOf(plain)).toEqual(phaseOf(withDelta));
    expect(phaseOf(must(await h.service.nextPhase(plain.id, "agent"))).phaseId).toBe("plan");
    const refused = await h.service.nextPhase(withDelta.id, "agent");
    expect(codeOf(refused)).toBe("phase-incomplete");
    expect(issuesOf(refused).map((i) => i.code)).toEqual(["gate-not-approved"]);
  });
});

describe("Next phase", () => {
  test("Moves exactly one phase", async () => {
    const h = await setup();
    const change = await started(h, "x");
    await moveTo(h, change.id, "plan");
    const after = must(await h.service.nextPhase(change.id, "agent"));
    expect(phaseOf(after)).toEqual({ phaseId: "build", kind: "build", iteration: 1 });
    expect(h.bus.published.at(-1)).toMatchObject({
      type: "change.phase-entered",
      payload: { changeId: change.id, phaseId: "build", phaseKind: "build" },
    });
  });

  test("Every missing condition is listed", async () => {
    const h = await setup();
    const change = await started(h, "x");
    await moveTo(h, change.id, "review");
    h.exitCheck.report(change.id, "review", [finding(1), finding(2, "major")]);
    const result = await h.service.nextPhase(change.id, "agent");
    expect(codeOf(result)).toBe("phase-incomplete");
    expect(issuesOf(result)).toEqual([finding(1), finding(2, "major")]);
    expect(phaseOf(must(await h.service.get(change.id))).phaseId).toBe("review");
  });

  test("lists gate, findings and dependency issues together", async () => {
    const h = await setup({ rules: { dependencyBlock: "build", planGate: "always" } });
    const dep = await create(h, "dep");
    const change = await started(h, "x", { dependsOn: [dep.id] });
    await moveTo(h, change.id, "plan");
    h.gates.approve(change.id, "plan", 2); // another iteration
    h.exitCheck.report(change.id, "plan", [finding(1)]);
    const result = await h.service.nextPhase(change.id, "agent");
    expect(issuesOf(result).map((i) => [i.source, i.subject])).toEqual([
      ["gate", "plan"],
      ["review-findings", "F1"],
      ["dependency", dep.id],
    ]);
  });

  test("Paused change cannot move", async () => {
    const h = await setup();
    const change = await started(h, "x");
    must(await h.service.pause(change.id, "user"));
    expect(codeOf(await h.service.nextPhase(change.id, "agent"))).toBe("change-paused");
  });

  test("Last phase", async () => {
    const h = await setup();
    const change = await started(h, "x");
    const atShip = await moveTo(h, change.id, "ship");
    expect(codeOf(await h.service.nextPhase(change.id, "agent"))).toBe("last-phase");
    expect(must(await h.service.get(change.id))).toEqual(atShip);
  });

  test("not-started and closed changes cannot move", async () => {
    const h = await setup();
    const draft = await create(h, "draft");
    expect(codeOf(await h.service.nextPhase(draft.id, "agent"))).toBe("not-started");
    must(await h.service.abandon(draft.id, "user"));
    expect(codeOf(await h.service.nextPhase(draft.id, "agent"))).toBe("change-closed");
  });
});

describe("Facts read again in the transaction of the move", () => {
  test("Plan written during the move", async () => {
    const h = await setup();
    const change = await started(h, "x");
    await moveTo(h, change.id, "plan");
    h.plans.revise(change.id);
    const check = h.exitCheck.issues.bind(h.exitCheck);
    h.exitCheck.issues = async (input) => {
      const issues = await check(input);
      h.plans.revise(change.id);
      return issues;
    };
    const result = await h.service.nextPhase(change.id, "agent");
    expect(codeOf(result)).toBe("phase-incomplete");
    expect(issuesOf(result).map((i) => [i.source, i.code])).toEqual([["units", "plan-changed"]]);
    expect(phaseOf(must(await h.service.get(change.id))).phaseId).toBe("plan");
    h.exitCheck.issues = check;
    expect(phaseOf(must(await h.service.nextPhase(change.id, "agent"))).phaseId).toBe("build");
  });

  test("Merged while the move is refused", async () => {
    const h = await setup();
    const a = await started(h, "a");
    const b = await started(h, "b", { dependsOn: [a.id] });
    await moveTo(h, a.id, "ship");
    await moveTo(h, b.id, "plan");
    h.gates.approve(a.id, "ship", 1);
    let merges = 0;
    const units: ChangeUnits = {
      transact: async (work) => {
        merges += 1;
        if (merges === 1) must(await h.service.recordMerge(a.id, "abc"));
        return h.deps.units.transact(work);
      },
    };
    const service = createChangesService({ ...h.deps, units });
    expect(phaseOf(must(await service.nextPhase(b.id, "agent"))).phaseId).toBe("build");
    const rows = await h.service.timeline(b.id);
    expect(rows.filter((s) => s.kind === "dependency-wait")).toEqual([]);
  });
});

describe("Dependency merged while a merge is recorded", () => {
  test("a dependency merged after the facts were read does not refuse the merge", async () => {
    const h = await setup();
    const a = await started(h, "a");
    const b = await started(h, "b");
    for (const { id } of [a, b]) {
      await moveTo(h, id, "ship");
      h.gates.approve(id, "ship", 1);
    }
    must(await h.service.setDependencies(b.id, [a.id], "user"));
    let units = 0;
    const transact: ChangeUnits["transact"] = async (work) => {
      units += 1;
      if (units === 1) must(await h.service.recordMerge(a.id, "a-sha"));
      return h.deps.units.transact(work);
    };
    const service = createChangesService({ ...h.deps, units: { transact } });
    expect(must(await service.recordMerge(b.id, "b-sha")).state.stage).toBe("closed");
  });
});

describe("Gates of the phase that is left", () => {
  test("Gate not needed any more", async () => {
    const h = await setup();
    const change = await started(h, "x");
    const other = await started(h, "y");
    h.deltas.add(change.id);
    h.gates.request(change.id, "define");
    h.gates.request(other.id, "define");
    expect(codeOf(await h.service.nextPhase(change.id, "agent"))).toBe("phase-incomplete");
    expect(h.gates.withdrawn).toEqual([]);
    h.deltas.remove(change.id);
    expect(phaseOf(must(await h.service.nextPhase(change.id, "agent"))).phaseId).toBe("plan");
    expect(h.gates.withdrawn).toEqual([
      { changeId: change.id, gate: "define", reason: "the change moved to plan" },
    ]);
    expect(h.gates.open).toEqual([{ changeId: other.id, gate: "define" }]);
  });

  test("Open gate of the phase that is left", async () => {
    const h = await setup();
    const change = await started(h, "x");
    await moveTo(h, change.id, "plan");
    h.gates.request(change.id, "plan");
    moved(must(await returnTo(h, change.id, "define")));
    expect(h.gates.open).toEqual([]);
    expect(h.gates.withdrawn).toEqual([
      { changeId: change.id, gate: "plan", reason: "the change returned to define" },
    ]);
  });

  test("Return that does not move", async () => {
    const h = await setup();
    const change = await started(h, "x");
    for (let n = 1; n <= 3; n++) {
      await moveTo(h, change.id, "build");
      moved(must(await returnTo(h, change.id, "define")));
    }
    await moveTo(h, change.id, "build");
    h.gates.request(change.id, "build");
    expect(must(await returnTo(h, change.id, "define")).kind).toBe("stuck-raised");
    expect(h.gates.open).toEqual([{ changeId: change.id, gate: "build" }]);
  });

  test("a move that cannot be stored leaves the gate open", async () => {
    let isFull = false;
    const h = await setup({
      repos: (db) => {
        const repo = sqliteChangeRepositories(db);
        return {
          ...repo,
          save: async (change, expected) => {
            if (isFull) throw new Error("disk full");
            return repo.save(change, expected);
          },
        };
      },
    });
    const change = await started(h, "x");
    h.gates.request(change.id, "define");
    isFull = true;
    await expect(h.service.nextPhase(change.id, "agent")).rejects.toThrow("disk full");
    expect(h.gates.open).toEqual([{ changeId: change.id, gate: "define" }]);
    expect(h.gates.withdrawn).toEqual([]);
  });
});

describe("Spec phase without a spec delta", () => {
  test("A fix without a spec change passes define in one call", async () => {
    const h = await setup();
    const change = await started(h, "fix");
    expect(phaseOf(must(await h.service.nextPhase(change.id, "agent"))).phaseId).toBe("plan");
  });

  test("A delta requires the Define gate", async () => {
    const h = await setup();
    const change = await started(h, "fix");
    h.deltas.add(change.id);
    const result = await h.service.nextPhase(change.id, "agent");
    expect(issuesOf(result)).toMatchObject([
      { source: "gate", code: "gate-not-approved", subject: "define" },
    ]);
  });
});

describe("Delta written during the move", () => {
  test("Delta written during the move", async () => {
    const bound = new FakeSpecDeltas();
    const h = await setup();
    const change = await started(h, "x");
    bound.add(change.id);
    const units = new FakeChangeUnits(h.store.db, h.deps.clock, { ...h, deltas: bound });
    const service = createChangesService({ ...h.deps, units });
    const result = await service.nextPhase(change.id, "agent");
    expect(codeOf(result)).toBe("phase-incomplete");
    expect(issuesOf(result)).toMatchObject([{ source: "gate", code: "gate-not-approved" }]);
    expect(phaseOf(must(await h.service.get(change.id))).phaseId).toBe("define");
  });
});

describe("Gates on phase exit", () => {
  test("Escalating gate with on-escalation", async () => {
    const h = await setup({ rules: { dependencyBlock: "build", planGate: "on-escalation" } });
    const change = await started(h, "x");
    must(await h.service.nextPhase(change.id, "agent"));
    expect(phaseOf(must(await h.service.nextPhase(change.id, "agent"))).phaseId).toBe("build");
  });

  test("an escalated plan needs its gate under on-escalation", async () => {
    const h = await setup({ rules: { dependencyBlock: "build", planGate: "on-escalation" } });
    const change = await started(h, "x");
    must(await h.service.nextPhase(change.id, "agent"));
    h.gates.escalate(change.id, "plan", 1);
    expect(codeOf(await h.service.nextPhase(change.id, "agent"))).toBe("phase-incomplete");
  });

  test("planGate always requires the escalating gate", async () => {
    const h = await setup({ rules: { dependencyBlock: "build", planGate: "always" } });
    const change = await started(h, "x");
    must(await h.service.nextPhase(change.id, "agent"));
    const result = await h.service.nextPhase(change.id, "agent");
    expect(issuesOf(result)).toMatchObject([{ source: "gate", subject: "plan" }]);
  });

  test("Approval of an earlier iteration does not count", async () => {
    const h = await setup();
    const change = await started(h, "x");
    h.deltas.add(change.id);
    await moveTo(h, change.id, "build");
    const back = moved(must(await returnTo(h, change.id, "define")));
    expect(phaseOf(back)).toMatchObject({ phaseId: "define", iteration: 2 });
    const result = await h.service.nextPhase(change.id, "agent");
    expect(issuesOf(result)).toMatchObject([{ source: "gate", subject: "define" }]);
  });
});

describe("Phase exit checks", () => {
  test("Open findings of any severity block the phase", async () => {
    const h = await setup();
    const change = await started(h, "x");
    h.exitCheck.report(change.id, "define", [finding(1, "minor")]);
    const result = await h.service.nextPhase(change.id, "agent");
    expect(issuesOf(result)).toEqual([finding(1, "minor")]);
  });

  test("A phase without a review passes", async () => {
    const h = await setup();
    const change = await started(h, "x");
    await moveTo(h, change.id, "plan");
    expect(phaseOf(must(await h.service.nextPhase(change.id, "agent"))).phaseId).toBe("build");
  });

  test("The flow decides where review happens", async () => {
    const h = await setup();
    const short: Flow = {
      changeIterations: 3,
      phases: [
        { id: "define", kind: "specify", gate: "human", checks: [] },
        { id: "build", kind: "build", gate: "self", checks: [] },
        { id: "ship", kind: "ship", gate: "human", checks: [] },
      ],
    };
    const agent = await started(h, "agent");
    h.flows.setFlow("v-short", short);
    h.flows.setPin(P1, { packId: "short", versionId: "v-short", number: 1 });
    const shortChange = await started(h, "short");
    await moveTo(h, shortChange.id, "build");
    expect(phaseOf(must(await h.service.nextPhase(shortChange.id, "agent"))).phaseId).toBe("ship");
    await moveTo(h, agent.id, "build");
    expect(phaseOf(must(await h.service.nextPhase(agent.id, "agent"))).phaseId).toBe("review");
  });
});

describe("Dependency block before build", () => {
  test("Plan runs in parallel, build waits", async () => {
    const h = await setup();
    const dep = await started(h, "dep");
    const change = await started(h, "x", { dependsOn: [dep.id] });
    expect(phaseOf(must(await h.service.nextPhase(change.id, "agent"))).phaseId).toBe("plan");
    const refused = await h.service.nextPhase(change.id, "agent");
    expect(issuesOf(refused)).toMatchObject([{ source: "dependency", subject: dep.id }]);
    expect(await statusOf(h, change.id)).toEqual({
      status: "blocked",
      reasons: [{ code: "dependency-not-merged", changeId: dep.id }],
    });
    const again = await h.service.nextPhase(change.id, "agent");
    expect(codeOf(again)).toBe("phase-incomplete");
    const waits = (await h.service.timeline(change.id)).filter((s) => s.kind === "dependency-wait");
    expect(waits).toMatchObject([{ phaseId: "plan", iteration: 1, detail: dep.id }]);
    await merge(h, dep.id);
    expect((await statusOf(h, change.id)).status).not.toBe("blocked");
  });
});

describe("Return to an earlier phase", () => {
  test("Back to any earlier phase", async () => {
    const h = await setup();
    const change = await started(h, "x");
    await moveTo(h, change.id, "review");
    const back = moved(
      must(
        await h.service.returnToPhase(
          change.id,
          { phaseId: "plan", reason: "U3 needs a new unit" },
          "agent",
        ),
      ),
    );
    expect(phaseOf(back)).toEqual({ phaseId: "plan", kind: "plan", iteration: 2 });
    expect((await h.service.timeline(change.id)).at(-1)).toMatchObject({
      kind: "phase-returned",
      phaseId: "plan",
      iteration: 2,
      reason: "U3 needs a new unit",
    });
    expect(h.eventTypes().slice(-2)).toEqual(["change.phase-returned", "change.phase-entered"]);
  });

  test("Forward or same phase is refused", async () => {
    const h = await setup();
    const change = await started(h, "x");
    await moveTo(h, change.id, "plan");
    expect(codeOf(await returnTo(h, change.id, "plan"))).toBe("invalid-return-target");
    expect(codeOf(await returnTo(h, change.id, "ship"))).toBe("invalid-return-target");
    expect(phaseOf(must(await h.service.get(change.id))).phaseId).toBe("plan");
  });
});

describe("Return during the closing of a change", () => {
  test("Return during a merge", async () => {
    const h = await setup();
    const change = await started(h, "x");
    const atShip = await moveTo(h, change.id, "ship");
    const rows = (await h.service.timeline(change.id)).length;
    const published = h.bus.published.length;
    h.closing.setAnswer("merge-in-progress");
    expect(codeOf(await returnTo(h, change.id, "build"))).toBe("merge-in-progress");
    expect(must(await h.service.get(change.id))).toEqual(atShip);
    expect(await h.service.timeline(change.id)).toHaveLength(rows);
    expect(h.bus.published).toHaveLength(published);
  });

  test("a return tells the closing port once, a refused one never", async () => {
    const h = await setup();
    const change = await started(h, "x");
    await moveTo(h, change.id, "review");
    expect(codeOf(await returnTo(h, change.id, "ship"))).toBe("invalid-return-target");
    expect(h.closing.calls).toEqual([]);
    must(await returnTo(h, change.id, "build"));
    expect(h.closing.calls).toEqual([{ kind: "returned", projectId: P1, changeId: change.id }]);
  });
});

describe("Change iterations cap", () => {
  async function capped(h: Harness) {
    const change = await started(h, "x");
    for (let n = 1; n <= 3; n++) {
      await moveTo(h, change.id, "build");
      moved(must(await returnTo(h, change.id, "define")));
    }
    await moveTo(h, change.id, "build");
    return change;
  }

  test("The cap raises Stuck", async () => {
    const h = await setup();
    const change = await capped(h);
    const before = must(await h.service.get(change.id));
    const result = must(await returnTo(h, change.id, "define"));
    expect(result.kind).toBe("stuck-raised");
    expect(must(await h.service.get(change.id))).toEqual(before);
    expect(h.stuck.raised).toMatchObject([{ changeId: change.id, iterations: 3 }]);
    expect((await h.service.timeline(change.id)).at(-1)?.kind).toBe("stuck-raised");
    expect(h.bus.published.at(-1)).toMatchObject({
      type: "change.step-recorded",
      payload: { changeId: change.id, step: "stuck-raised" },
    });
  });

  test("a repeated over-cap return gives the same request and records no row", async () => {
    const h = await setup();
    const change = await capped(h);
    const first = must(await returnTo(h, change.id, "define"));
    const rows = (await h.service.timeline(change.id)).length;
    const board = await h.service.boardVersion(P1);
    const second = must(await returnTo(h, change.id, "define"));
    expect(second).toEqual(first);
    expect(await h.service.timeline(change.id)).toHaveLength(rows);
    expect(await h.service.boardVersion(P1)).toBe(board);
    expect(h.stuck.raised).toHaveLength(1);
  });

  test("an over-cap return run before the transaction opens leaves one row and one request", async () => {
    const h = await setup();
    const change = await capped(h);
    let other: ReturnOutcome | undefined;
    const units: ChangeUnits = {
      transact: async (work) => {
        other ??= must(await returnTo(h, change.id, "define"));
        return h.deps.units.transact(work);
      },
    };
    const service = createChangesService({ ...h.deps, units });
    const request = { phaseId: "define", reason: "back to define" };
    const first = must(await service.returnToPhase(change.id, request, "agent"));
    expect(first).toEqual(present(other, "the other return"));
    const rows = (await h.service.timeline(change.id)).filter((s) => s.kind === "stuck-raised");
    expect(rows).toHaveLength(1);
    expect(h.stuck.raised).toHaveLength(1);
  });

  test("Failed row leaves no Stuck request", async () => {
    const h = await setup({
      repos: (db) => {
        const repo = sqliteChangeRepositories(db);
        return {
          ...repo,
          appendSteps: async (steps) => {
            if (steps.some((s) => s.kind === "stuck-raised")) throw new Error("disk full");
            return repo.appendSteps(steps);
          },
        };
      },
    });
    const change = await capped(h);
    const rows = await h.service.timeline(change.id);
    const published = h.bus.published.length;
    const raisedInUnit: string[] = [];
    const raise = h.stuck.raise.bind(h.stuck);
    h.stuck.raise = async (req) => {
      const raised = await raise(req);
      raisedInUnit.push(raised.id);
      return raised;
    };
    await expect(returnTo(h, change.id, "define")).rejects.toThrow("disk full");
    expect(raisedInUnit).toHaveLength(1);
    expect(h.stuck.raised).toEqual([]);
    expect(await h.service.timeline(change.id)).toEqual(rows);
    expect(h.bus.published).toHaveLength(published);
  });

  test("Failed Stuck request leaves no row", async () => {
    const h = await setup();
    const change = await capped(h);
    const rows = (await h.service.timeline(change.id)).length;
    const published = h.bus.published.length;
    const raise = h.stuck.raise.bind(h.stuck);
    h.stuck.raise = async () => {
      throw new Error("down");
    };
    await expect(returnTo(h, change.id, "define")).rejects.toThrow("down");
    expect(await h.service.timeline(change.id)).toHaveLength(rows);
    expect(h.bus.published).toHaveLength(published);
    h.stuck.raise = raise;
    expect(must(await returnTo(h, change.id, "define")).kind).toBe("stuck-raised");
  });

  test("an over-cap return during a merge raises no Stuck request", async () => {
    const h = await setup();
    const change = await capped(h);
    const rows = (await h.service.timeline(change.id)).length;
    h.closing.setAnswer("merge-in-progress");
    expect(codeOf(await returnTo(h, change.id, "define"))).toBe("merge-in-progress");
    expect(h.stuck.raised).toEqual([]);
    expect(await h.service.timeline(change.id)).toHaveLength(rows);
  });

  test("Row without a request gets its request", async () => {
    const h = await setup();
    const change = await capped(h);
    must(await returnTo(h, change.id, "define"));
    h.stuck.raised.length = 0;
    const repeated = must(await returnTo(h, change.id, "define"));
    if (repeated.kind !== "stuck-raised") throw new Error("expected stuck-raised");
    expect(h.stuck.raised.map((r) => r.id)).toEqual([repeated.requestId]);
    const rows = await h.service.timeline(change.id);
    expect(rows.filter((s) => s.kind === "stuck-raised")).toHaveLength(1);
  });

  test("An allowing answer moves past the cap", async () => {
    const h = await setup();
    const change = await capped(h);
    const raised = must(await returnTo(h, change.id, "define"));
    if (raised.kind !== "stuck-raised") throw new Error("expected stuck-raised");
    h.stuck.setAnswer(raised.requestId, "allowing");
    const back = moved(
      must(await returnTo(h, change.id, "define", { stuckRequestId: raised.requestId })),
    );
    expect(phaseOf(back)).toMatchObject({ phaseId: "define", iteration: 5 });
    expect(back.state).toMatchObject({ changeIterations: 1 });
  });

  test("a new episode raises a new request and the old allowing request no longer moves", async () => {
    const h = await setup();
    const change = await capped(h);
    const first = must(await returnTo(h, change.id, "define"));
    if (first.kind !== "stuck-raised") throw new Error("expected stuck-raised");
    h.stuck.setAnswer(first.requestId, "allowing");
    moved(must(await returnTo(h, change.id, "define", { stuckRequestId: first.requestId })));
    for (let n = 2; n <= 3; n++) {
      await moveTo(h, change.id, "build");
      moved(must(await returnTo(h, change.id, "define")));
    }
    await moveTo(h, change.id, "build");

    const reused = await returnTo(h, change.id, "define", { stuckRequestId: first.requestId });
    expect(codeOf(reused)).toBe("stuck-not-allowing");
    expect(phaseOf(must(await h.service.get(change.id))).phaseId).toBe("build");

    const second = must(await returnTo(h, change.id, "define"));
    if (second.kind !== "stuck-raised") throw new Error("expected stuck-raised");
    expect(second.requestId).not.toBe(first.requestId);
    expect(h.stuck.raised).toHaveLength(2);
    const rows = (await h.service.timeline(change.id)).filter((s) => s.kind === "stuck-raised");
    expect(rows).toHaveLength(2);

    h.stuck.setAnswer(second.requestId, "allowing");
    const back = moved(
      must(await returnTo(h, change.id, "define", { stuckRequestId: second.requestId })),
    );
    expect(back.state).toMatchObject({ changeIterations: 1 });
  });

  test("An unanswered Stuck request does not move", async () => {
    const h = await setup();
    const change = await capped(h);
    const raised = must(await returnTo(h, change.id, "define"));
    if (raised.kind !== "stuck-raised") throw new Error("expected stuck-raised");
    const before = must(await h.service.get(change.id));
    const result = await returnTo(h, change.id, "define", { stuckRequestId: raised.requestId });
    expect(codeOf(result)).toBe("stuck-not-allowing");
    expect(must(await h.service.get(change.id))).toEqual(before);
  });
});

describe("Newest answer at the iterations cap", () => {
  const raisedId = (r: ReturnOutcome) => {
    if (r.kind !== "stuck-raised") throw new Error(`expected stuck-raised, got ${r.kind}`);
    return r.requestId;
  };
  const rowsOfKind = async (h: Harness, id: ChangeId, kind: string) =>
    (await h.service.timeline(id)).filter((s) => s.kind === kind);

  /** A change in `build` that reached the cap, with its first Stuck request open. */
  async function stuck() {
    const h = await setup();
    const { id } = await started(h, "x");
    await spend(h, id, 3);
    return { h, id, first: raisedId(must(await returnTo(h, id, "define"))) };
  }

  /** Returns to `define` `times` times and ends in `build`. */
  async function spend(h: Harness, id: ChangeId, times: number) {
    for (let n = 1; n <= times; n++) {
      await moveTo(h, id, "build");
      moved(must(await returnTo(h, id, "define")));
    }
    await moveTo(h, id, "build");
  }

  test("Allowed return without the id", async () => {
    const { h, id, first } = await stuck();
    h.stuck.setAnswer(first, "allowing");
    const back = moved(must(await returnTo(h, id, "define")));
    expect(phaseOf(back)).toMatchObject({ phaseId: "define", iteration: 5 });
    expect(back.state).toMatchObject({ changeIterations: 1 });
    expect((await rowsOfKind(h, id, "phase-returned")).at(-1)).toMatchObject({ detail: first });
  });

  test("Used answer allows one return", async () => {
    const { h, id, first } = await stuck();
    h.stuck.setAnswer(first, "allowing");
    moved(must(await returnTo(h, id, "define")));
    await spend(h, id, 2);
    const second = raisedId(must(await returnTo(h, id, "define")));
    expect(second).not.toBe(first);
    expect(h.stuck.raised.map((r) => r.iterations)).toEqual([3, 6]);
    expect(phaseOf(must(await h.service.get(id))).phaseId).toBe("build");
    expect(await rowsOfKind(h, id, "stuck-raised")).toHaveLength(2);
  });

  test("each answer allows one return with a cap of 0", async () => {
    const h = await setup();
    h.flows.setFlow(PIN_V2.versionId, { ...AGENT_FLOW, changeIterations: 0 });
    const { id } = await started(h, "x");
    const used = new Set<string>();
    for (let n = 1; n <= 3; n++) {
      await moveTo(h, id, "build");
      const raised = raisedId(must(await returnTo(h, id, "define")));
      used.add(raised);
      h.stuck.setAnswer(raised, "allowing");
      moved(must(await returnTo(h, id, "define")));
    }
    expect(used.size).toBe(3);
  });

  test("Return after stop with the id", async () => {
    const { h, id, first } = await stuck();
    h.stuck.setAnswer(first, "not-allowing");
    const before = must(await h.service.get(id));
    const result = await returnTo(h, id, "define", { stuckRequestId: first });
    expect(codeOf(result)).toBe("stuck-not-allowing");
    expect(h.stuck.raised).toHaveLength(1);
    expect(must(await h.service.get(id))).toEqual(before);
  });

  test("Return after stop with a new reason", async () => {
    const { h, id, first } = await stuck();
    h.stuck.setAnswer(first, "not-allowing");
    const before = must(await h.service.get(id));
    const again = { phaseId: "define", reason: "the API was removed" };
    const second = raisedId(must(await h.service.returnToPhase(id, again, "agent")));
    expect(second).not.toBe(first);
    expect(h.stuck.raised.at(-1)).toMatchObject({ id: second, reason: again.reason });
    expect(await h.stuck.latest({ changeId: id, iterations: 3 })).toEqual({
      id: second,
      answer: "pending",
    });
    expect(must(await h.service.get(id))).toEqual(before);
    expect(await rowsOfKind(h, id, "stuck-raised")).toHaveLength(2);
    expect(raisedId(must(await returnTo(h, id, "define")))).toBe(second);
    expect(await rowsOfKind(h, id, "stuck-raised")).toHaveLength(2);
  });

  test("Stuck request of another cause", async () => {
    const { h, id, first } = await stuck();
    h.stuck.setAnswer(first, "allowing");
    const ofUnit = idOf("request", "unit-stuck");
    h.stuck.setAnswer(ofUnit, "allowing");
    const result = await returnTo(h, id, "define", { stuckRequestId: ofUnit });
    expect(codeOf(result)).toBe("stuck-not-allowing");
    expect(phaseOf(must(await h.service.get(id))).phaseId).toBe("build");
  });

  test("a stop stored between the read and the transaction opens a new request with its row", async () => {
    const { h, id, first } = await stuck();
    const units: ChangeUnits = {
      transact: (work) => {
        h.stuck.setAnswer(first, "not-allowing");
        return h.deps.units.transact(work);
      },
    };
    const service = createChangesService({ ...h.deps, units });
    const request = { phaseId: "define", reason: "again" };
    const second = raisedId(must(await service.returnToPhase(id, request, "agent")));
    expect(second).not.toBe(first);
    expect(await rowsOfKind(h, id, "stuck-raised")).toHaveLength(2);
  });
});

describe("Pinned flow", () => {
  test("A started change keeps the flow of its pinned version", async () => {
    const h = await setup();
    const v2: Flow = {
      changeIterations: 3,
      phases: [
        { id: "define", kind: "specify", gate: "human", checks: [] },
        { id: "plan", kind: "plan", gate: "self", checks: [] },
        { id: "build", kind: "build", gate: "self", checks: [] },
      ],
    };
    h.flows.setFlow(PIN_V2.versionId, v2);
    const change = await started(h, "x");
    h.flows.setFlow("v3", {
      changeIterations: 3,
      phases: [present(v2.phases[0], "phase 0"), present(v2.phases[2], "phase 2")],
    });
    h.flows.setPin(P1, { packId: "agent-skills", versionId: "v3", number: 3 });
    expect(phaseOf(must(await h.service.nextPhase(change.id, "agent"))).phaseId).toBe("plan");
  });

  test("A later project pack switch does not change the pin", async () => {
    const h = await setup();
    const change = await started(h, "x");
    await merge(h, change.id);
    h.flows.setPin(P1, { packId: "superpowers", versionId: "sp-1", number: 1 });
    const read = must(await h.service.get(change.id));
    expect(read.state).toMatchObject({ stage: "closed", pin: PIN_V2 });
  });
});

describe("Merge recorded", () => {
  test("Merge needs the Ship gate", async () => {
    const h = await setup();
    const change = await started(h, "x");
    await moveTo(h, change.id, "ship");
    const result = await h.service.recordMerge(change.id, "abc");
    expect(issuesOf(result)).toMatchObject([{ source: "gate", subject: "ship" }]);
    expect(must(await h.service.get(change.id)).state.stage).toBe("started");
    expect(h.closing.calls).toEqual([]);
  });

  test("a merge tells the closing port once with the sha", async () => {
    const h = await setup();
    const change = await started(h, "x");
    await merge(h, change.id, "abc");
    expect(h.closing.calls).toEqual([
      { kind: "merged", projectId: P1, changeId: change.id, sha: "abc" },
    ]);
  });

  test("a change saved while the merge gathers its facts tells the closing port once", async () => {
    const h = await setup();
    const change = await started(h, "x");
    await moveTo(h, change.id, "ship");
    h.gates.approve(change.id, "ship", 1);
    let asked = 0;
    h.deps.deltas.has = async (id) => {
      asked += 1;
      if (asked === 1) must(await h.service.setPriority(id, "high", "user"));
      return false;
    };
    const merged = must(await h.service.recordMerge(change.id, "abc"));
    expect(asked).toBe(2);
    expect(merged.priority).toBe("high");
    expect(h.closing.calls).toEqual([
      { kind: "merged", projectId: P1, changeId: change.id, sha: "abc" },
    ]);
  });

  test("Refused delta keeps the change open", async () => {
    const h = await setup();
    const change = await started(h, "x");
    const atShip = await moveTo(h, change.id, "ship");
    h.gates.approve(change.id, "ship", 1);
    const conflict: ExitIssue = {
      source: "durable-docs",
      code: "spec-conflict",
      message: "the item moved on",
      subject: "req-1",
    };
    h.closing.refuseMerge([conflict]);
    const rows = (await h.service.timeline(change.id)).length;
    const board = await h.service.boardVersion(P1);
    const published = h.bus.published.length;
    const result = await h.service.recordMerge(change.id, "abc");
    expect(codeOf(result)).toBe("phase-incomplete");
    expect(issuesOf(result)).toEqual([conflict]);
    expect(must(await h.service.get(change.id))).toEqual(atShip);
    expect(await h.service.timeline(change.id)).toHaveLength(rows);
    expect(await h.service.boardVersion(P1)).toBe(board);
    expect(h.bus.published).toHaveLength(published);
    expect(h.sessions.closed).toEqual([]);
  });

  test("Merge and doc versions commit together", async () => {
    const h = await setup({
      repos: (db) => {
        const repo = sqliteChangeRepositories(db);
        return {
          ...repo,
          save: async (change, expected) => {
            if (change.state.stage === "closed") throw new Error("disk full");
            return repo.save(change, expected);
          },
        };
      },
    });
    const change = await started(h, "x");
    const atShip = await moveTo(h, change.id, "ship");
    h.gates.approve(change.id, "ship", 1);
    const asked: string[] = [];
    const apply = h.closing.merged.bind(h.closing);
    h.closing.merged = (req) => {
      asked.push(req.sha);
      return apply(req);
    };
    const published = h.bus.published.length;
    await expect(h.service.recordMerge(change.id, "abc")).rejects.toThrow("disk full");
    expect(asked).toEqual(["abc"]);
    expect(h.closing.calls).toEqual([]);
    expect(must(await h.service.get(change.id))).toEqual(atShip);
    expect(h.bus.published).toHaveLength(published);
    expect(h.sessions.closed).toEqual([]);
  });

  test("Merge satisfies dependents", async () => {
    const h = await setup();
    const a = await started(h, "a");
    const b = await create(h, "b", { dependsOn: [a.id] });
    const session = await h.service.mainSession(a.id);
    const merged = await merge(h, a.id, "abc");
    expect(merged.state).toMatchObject({
      stage: "closed",
      outcome: { kind: "merged", sha: "abc" },
    });
    expect(h.bus.published.at(-1)).toMatchObject({
      type: "change.merged",
      payload: { changeId: a.id, sha: "abc" },
    });
    expect((await statusOf(h, a.id)).status).toBe("done");
    expect((await statusOf(h, b.id)).status).toBe("ready");
    expect(h.sessions.closed).toEqual([present(session, "the main session")]);
  });

  test("merge applies the start dependency rule", async () => {
    const h = await setup();
    const dep = await create(h, "dep");
    const change = await started(h, "x");
    await moveTo(h, change.id, "ship");
    must(await h.service.setDependencies(change.id, [dep.id], "user"));
    h.gates.approve(change.id, "ship", 1);
    const result = await h.service.recordMerge(change.id, "abc");
    expect(issuesOf(result)).toMatchObject([{ source: "dependency", subject: dep.id }]);
  });
});

describe("Merge issues read", () => {
  test("Issues without a write", async () => {
    const h = await setup();
    const dep = await create(h, "dep");
    const change = await started(h, "x");
    await moveTo(h, change.id, "ship");
    must(await h.service.setDependencies(change.id, [dep.id], "user"));
    const rows = (await h.service.timeline(change.id)).length;
    const board = await h.service.boardVersion(P1);
    const published = h.bus.published.length;
    const issues = must(await h.service.mergeIssues(change.id));
    expect(issues.map((i) => [i.source, i.subject])).toEqual([
      ["gate", "ship"],
      ["dependency", dep.id],
    ]);
    expect(await h.service.timeline(change.id)).toHaveLength(rows);
    expect(await h.service.boardVersion(P1)).toBe(board);
    expect(h.bus.published).toHaveLength(published);
    expect(h.closing.calls).toEqual([]);
    expect(issuesOf(await h.service.recordMerge(change.id, "abc"))).toEqual([...issues]);
  });

  test("Nothing blocks", async () => {
    const h = await setup();
    const change = await started(h, "x");
    await moveTo(h, change.id, "ship");
    h.gates.approve(change.id, "ship", 1);
    expect(must(await h.service.mergeIssues(change.id))).toEqual([]);
  });

  test("Change outside ship", async () => {
    const h = await setup();
    const change = await started(h, "x");
    await moveTo(h, change.id, "build");
    expect(codeOf(await h.service.mergeIssues(change.id))).toBe("not-in-ship-phase");
    const span = h.tracer.spans.findLast((s) => s.name === "changes.mergeIssues");
    expect(span?.attributes).toEqual({
      "change.id": change.id,
      "project.id": P1,
      "error.code": "not-in-ship-phase",
    });
  });

  test("not-started, closed and unknown changes are refused", async () => {
    const h = await setup();
    const draft = await create(h, "draft");
    expect(codeOf(await h.service.mergeIssues(draft.id))).toBe("not-in-ship-phase");
    must(await h.service.abandon(draft.id, "user"));
    expect(codeOf(await h.service.mergeIssues(draft.id))).toBe("not-in-ship-phase");
    expect(codeOf(await h.service.mergeIssues(idOf("change", "nope")))).toBe("change-not-found");
  });
});

describe("stale facts", () => {
  test("a change saved between fact gathering and the unit gives a version conflict retry", async () => {
    const h = await setup();
    const change = await started(h, "x");
    let asked = 0;
    h.deps.deltas.has = async (id) => {
      asked += 1;
      if (asked === 1) must(await h.service.setPriority(id, "high", "user"));
      return false;
    };
    const after = must(await h.service.nextPhase(change.id, "agent"));
    expect(asked).toBe(3);
    expect(after.priority).toBe("high");
    expect(phaseOf(after).phaseId).toBe("plan");
  });

  test("a unit that keeps conflicting throws", async () => {
    const h = await setup();
    const change = await started(h, "x");
    let flip = false;
    h.deps.deltas.has = async (id) => {
      flip = !flip;
      must(await h.service.setPriority(id, flip ? "high" : "low", "user"));
      return false;
    };
    await expect(h.service.nextPhase(change.id, "agent")).rejects.toThrow(
      `change ${change.id} kept changing`,
    );
  });
});

describe("Phase entry after a move", () => {
  const entries = (h: Harness) => h.inputs.inputs.filter((i) => i.key.includes(":phase:"));

  test("Next phase sends the phase entry with its milestone", async () => {
    const h = await setup();
    const change = await started(h, "x");
    h.phaseEntries.calls.length = 0;
    h.gates.approve(change.id, "define", 1);
    must(await h.service.nextPhase(change.id, "agent"));
    const key = `change:${change.id}:phase:plan:1`;
    expect(entries(h).filter((i) => i.key === key)).toMatchObject([
      { text: "phase:plan:1", trigger: { kind: "phase", id: key } },
    ]);
  });

  test("Return sends the phase entry with the return", async () => {
    const h = await setup();
    const change = await started(h, "x");
    await moveTo(h, change.id, "review");
    h.phaseEntries.calls.length = 0;
    must(
      await h.service.returnToPhase(
        change.id,
        { phaseId: "plan", reason: "U3 needs a new unit" },
        "agent",
      ),
    );
    expect(h.phaseEntries.calls).toHaveLength(1);
    expect(h.phaseEntries.calls[0]).toMatchObject({
      returnedFrom: { phaseId: "review", reason: "U3 needs a new unit" },
    });
    expect(entries(h).at(-1)?.key).toBe(`change:${change.id}:phase:plan:2`);
    expect(entries(h).at(-1)?.trigger).toBeDefined();
  });

  test("Stuck raised sends no phase entry", async () => {
    const h = await setup();
    const change = await started(h, "x");
    for (let n = 1; n <= 3; n++) {
      await moveTo(h, change.id, "build");
      must(await returnTo(h, change.id, "define"));
    }
    await moveTo(h, change.id, "build");
    const before = h.inputs.inputs.length;
    expect(must(await returnTo(h, change.id, "define")).kind).toBe("stuck-raised");
    expect(h.inputs.inputs).toHaveLength(before);
  });

  test("Refused move sends nothing", async () => {
    const h = await setup();
    const change = await started(h, "x");
    h.deltas.add(change.id);
    const before = h.inputs.inputs.length;
    expect(codeOf(await h.service.nextPhase(change.id, "agent"))).toBe("phase-incomplete");
    expect(h.inputs.inputs).toHaveLength(before);
  });

  test("Merge sends no phase entry", async () => {
    const h = await setup();
    const change = await started(h, "x");
    await moveTo(h, change.id, "ship");
    const before = h.inputs.inputs.length;
    h.gates.approve(change.id, "ship", 1);
    must(await h.service.recordMerge(change.id, "abc"));
    expect(h.inputs.inputs).toHaveLength(before);
  });

  test("Failed render does not refuse the move", async () => {
    const h = await setup();
    const change = await started(h, "x");
    h.gates.approve(change.id, "define", 1);
    h.phaseEntries.failNext();
    const next = must(await h.service.nextPhase(change.id, "agent"));
    expect(phaseOf(next).phaseId).toBe("plan");
    expect(entries(h).map((i) => i.key)).toEqual([`change:${change.id}:phase:define:1`]);
  });

  test("A throwing render does not refuse the move", async () => {
    const h = await setup();
    const change = await started(h, "x");
    h.gates.approve(change.id, "define", 1);
    h.phaseEntries.render = async () => {
      throw new Error("disk full");
    };
    const next = must(await h.service.nextPhase(change.id, "agent"));
    expect(phaseOf(next).phaseId).toBe("plan");
  });

  test("Refused enqueue does not refuse the move", async () => {
    const h = await setup();
    const change = await started(h, "x");
    h.gates.approve(change.id, "define", 1);
    h.inputs.failNext();
    expect(phaseOf(must(await h.service.nextPhase(change.id, "agent"))).phaseId).toBe("plan");
  });

  test("A throwing enqueue does not refuse the move", async () => {
    const h = await setup();
    const change = await started(h, "x");
    h.gates.approve(change.id, "define", 1);
    h.inputs.enqueue = async () => {
      throw new Error("pool gone");
    };
    expect(phaseOf(must(await h.service.nextPhase(change.id, "agent"))).phaseId).toBe("plan");
  });

  test("Change without a main session", async () => {
    const h = await setup();
    const created = await create(h, "x");
    h.sessions.failNext();
    must(await h.service.start(created.id, "user"));
    await moveTo(h, created.id, "plan");
    h.phaseEntries.calls.length = 0;
    h.logger.logs.length = 0;
    expect(phaseOf(must(await h.service.nextPhase(created.id, "agent"))).phaseId).toBe("build");
    expect(h.phaseEntries.calls).toEqual([]);
    expect(h.inputs.inputs).toEqual([]);
    const warnings = h.logger.logs.filter((l) => l.level === "warn");
    expect(warnings.map((l) => l.fields)).toEqual([
      expect.objectContaining({ changeId: created.id, code: "no-main-session" }),
    ]);
  });
});
