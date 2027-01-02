import { describe, expect, test } from "bun:test";
import {
  changesMigrations,
  sqliteChangeRepositories,
  type Change,
  type Flow,
} from "@livespec/changes";
import {
  domainError,
  err,
  idOf,
  ok,
  type Async,
  type ChangeId,
  type ModelRef,
  type ProjectId,
  type RequestId,
  type VerifyRunId,
} from "@livespec/contracts";
import {
  InMemoryGit,
  ManualClock,
  noopLogger,
  noopTracer,
  SequentialIdGenerator,
} from "@livespec/contracts/fakes";
import type { DecisionContext } from "@livespec/decider-system-one/server";
import type { DeltaOp, DocItem } from "@livespec/durable-docs";
import { capability, deltaOp, requirement } from "@livespec/durable-docs/testing";
import type { PackVersion } from "@livespec/packs";
import type { Project } from "@livespec/projects";
import { requestsMigrations, sqliteRequestRepositories } from "@livespec/requests";
import { requestOf, roundOf } from "@livespec/requests/testing";
import {
  RepoWorkspace,
  type ChangeRef,
  type UnitRef,
  type VerifyRun,
  type VerifyRunRequest,
} from "@livespec/repo-git";
import type { SessionRecord } from "@livespec/session-pool";
import { createTestStore } from "@livespec/store/testing";
import type { PlanIssue, Unit } from "@livespec/units";
import type { ChangeRefs } from "../../../apps/web/src/lib/server/composition/change-refs.ts";
import { changeRefsOf } from "../../../apps/web/src/lib/server/composition/change-refs.ts";
import type { AppDatabase } from "../../../apps/web/src/lib/server/composition/tokens.ts";
import { buildModeAdvisorOf } from "../../../apps/web/src/lib/server/composition/unit-advisor.ts";
import { unitRequestsOf } from "../../../apps/web/src/lib/server/composition/unit-requests.ts";
import {
  UNIT_VERIFY_TIMEOUT_MS,
  verifyRunsOf,
} from "../../../apps/web/src/lib/server/composition/unit-verify-runs.ts";
import { unitWorkspaceOf } from "../../../apps/web/src/lib/server/composition/unit-workspace.ts";
import {
  changeFactsOf,
  changeSpecOf,
  planGatesOf,
  planLimitsOf,
  unitsExitCheckOf,
} from "../../../apps/web/src/lib/server/composition/units-adapters.ts";

const P1: ProjectId = idOf("project", "p1");
const C1: ChangeId = idOf("change", "c1");
const U1 = idOf("unit", "u1");
const S1 = idOf("session", "s1");
const MAIN_MODEL: ModelRef = { agentId: idOf("agent", "a1"), modelId: "main-model" };
const ORCH_MODEL: ModelRef = { agentId: idOf("agent", "a0"), modelId: "orch-model" };

const FLOW: Flow = {
  phases: [
    { id: "define", kind: "specify", gate: "human", checks: [] },
    { id: "plan", kind: "plan", gate: "escalating", checks: ["size-limits"] },
    { id: "build", kind: "build", gate: "self", checks: [] },
  ],
  changeIterations: 3,
};

function changeAt(
  phaseId: string | undefined,
  patch: { paused?: boolean; mainSession?: typeof S1; closed?: boolean } = {},
): Change {
  const base = {
    id: C1,
    projectId: P1,
    name: "per-ip-cap",
    createdAt: new Date(0),
    priority: "normal",
    dependsOn: [],
    context: { summary: "", references: [], notes: [] },
    version: 4,
  } as const;
  if (patch.closed === true)
    return {
      ...base,
      state: { stage: "closed", outcome: { kind: "abandoned" }, closedAt: new Date(0) },
    };
  if (phaseId === undefined) return { ...base, state: { stage: "not-started" } };
  const phase = FLOW.phases.find((p) => p.id === phaseId);
  if (phase === undefined) throw new Error(phaseId);
  return {
    ...base,
    state: {
      stage: "started",
      pin: { packId: "pack", versionId: "v1", number: 1 },
      phase: { phaseId, kind: phase.kind, iteration: 2 },
      paused: patch.paused ?? false,
      mainSessionOpened: patch.mainSession !== undefined,
      startedAt: new Date(0),
      changeIterations: 0,
      leftPlan: false,
      phaseIterations: {},
    },
  };
}

const changesOf = (change: Change | undefined) => ({ get: async () => change });

const project: Project = {
  id: P1,
  repo: { forge: "github", host: "github.com", owner: "acme", name: "api" },
  integrationBranch: "main",
  clonePath: "/root/acme/api",
  createdAt: new Date(0),
  settings: {
    version: 1,
    value: {
      connection: "conn",
      orchestratorModel: ORCH_MODEL,
      mode: "premium",
      frontier: false,
      emptyTier: "up",
      planGate: "always",
      dependencyBlock: "start",
      specConcurrency: "lock",
      workflowPack: "agent-skills",
      writableFolders: [],
    },
  },
};
const projectsOf = () => ({ get: async () => ok(project) });

describe("ChangeFacts", () => {
  const facts = (change: Change | undefined) =>
    changeFactsOf(changesOf(change), { flow: async () => FLOW });

  test("pastPlan from the pinned flow", async () => {
    expect(await facts(changeAt("define")).get(C1)).toMatchObject({ pastPlan: false });
    expect(await facts(changeAt("plan")).get(C1)).toEqual({
      projectId: P1,
      name: "per-ip-cap",
      stage: "started",
      paused: false,
      phase: { id: "plan", kind: "plan", iteration: 2, checks: ["size-limits"] },
      pastPlan: false,
      pinVersionId: "v1",
    });
    expect(await facts(changeAt("build", { paused: true })).get(C1)).toMatchObject({
      pastPlan: true,
      paused: true,
    });
  });

  test("not started, closed and unknown changes", async () => {
    expect(await facts(changeAt(undefined)).get(C1)).toEqual({
      projectId: P1,
      name: "per-ip-cap",
      stage: "not-started",
      paused: false,
      pastPlan: false,
    });
    expect(await facts(changeAt(undefined, { closed: true })).get(C1)).toMatchObject({
      stage: "closed",
    });
    expect(await facts(undefined).get(C1)).toBeUndefined();
  });
});

describe("PlanLimits", () => {
  const version = (loops: Record<string, number>, limits: Record<string, number>) =>
    ({ manifest: { name: "p", phases: [], loops, limits } }) as unknown as PackVersion;

  test("reads the pinned pack with defaults 5, 8 and 3", async () => {
    const limitsOf = (v: PackVersion | undefined, change = changeAt("plan")) =>
      planLimitsOf(changesOf(change), { version: async () => v }).of(C1);
    expect(
      await limitsOf(version({ fix_rounds: 2 }, { max_units: 4, max_capabilities: 1 })),
    ).toEqual({ fixRounds: 2, maxUnits: 4, maxCapabilities: 1 });
    const defaults = { fixRounds: 5, maxUnits: 8, maxCapabilities: 3 };
    expect(await limitsOf(version({}, {}))).toEqual(defaults);
    expect(await limitsOf(undefined)).toEqual(defaults);
    expect(await limitsOf(version({ fix_rounds: 1 }, {}), changeAt(undefined))).toEqual(defaults);
  });
});

describe("ChangeSpec", () => {
  const CAP_A = idOf("doc", "cap-a");
  const CAP_B = idOf("doc", "cap-b");
  const LIVING = idOf("doc", "req-living");
  const MODIFIED = idOf("doc", "req-mod");
  const ADDED = idOf("doc", "req-add");
  // oxlint-disable-next-line unicorn/no-thenable -- Scenario.then is part of the contract
  const scenario = (name: string) => ({ name, when: ["w"], then: ["t"] });

  test("known, delta and capabilities", async () => {
    const living: DocItem[] = [
      capability({ id: CAP_A }),
      requirement({ id: LIVING, capabilityId: CAP_A, name: "Living", scenarios: [scenario("a")] }),
      requirement({ id: MODIFIED, capabilityId: CAP_A, name: "Old", scenarios: [scenario("old")] }),
    ];
    const preview: DocItem[] = [
      capability({ id: CAP_A }),
      capability({ id: CAP_B }),
      requirement({ id: LIVING, capabilityId: CAP_A, name: "Living", scenarios: [scenario("a")] }),
      requirement({ id: MODIFIED, capabilityId: CAP_A, name: "Mod", scenarios: [scenario("m")] }),
      requirement({ id: ADDED, capabilityId: CAP_B, name: "Add", scenarios: [scenario("x")] }),
    ];
    const ops: DeltaOp[] = [
      deltaOp({ changeId: C1, itemId: MODIFIED, kind: "requirement", op: "change", content: null }),
      deltaOp({ changeId: C1, itemId: ADDED, kind: "requirement", op: "add", content: null }),
      deltaOp({ changeId: C1, itemId: CAP_B, kind: "capability", op: "add", content: null }),
    ];
    const spec = await changeSpecOf(changesOf(changeAt("plan")), {
      living: async () => living,
      preview: async () => preview,
      delta: async () => ops,
    }).of(C1);
    expect(spec.hasDelta).toBe(true);
    expect([...spec.known.entries()]).toEqual([
      [LIVING, ["a"]],
      [MODIFIED, ["m"]],
      [ADDED, ["x"]],
    ]);
    expect(spec.delta).toEqual([
      { requirementId: MODIFIED, name: "Mod", capabilityId: CAP_A, scenarios: ["m"] },
      { requirementId: ADDED, name: "Add", capabilityId: CAP_B, scenarios: ["x"] },
    ]);
    expect(spec.capabilities).toBe(2);
  });

  test("known comes from the docs with the delta applied: a removed requirement is not known", async () => {
    const living = [
      requirement({ id: LIVING, capabilityId: CAP_A, scenarios: [scenario("a")] }),
      requirement({ id: MODIFIED, capabilityId: CAP_A, scenarios: [scenario("m")] }),
    ];
    const spec = await changeSpecOf(changesOf(changeAt("plan")), {
      living: async () => living,
      preview: async () => [living[1]!],
      delta: async () => [
        deltaOp({ changeId: C1, itemId: LIVING, kind: "requirement", op: "remove", content: null }),
      ],
    }).of(C1);
    expect(spec.known.has(LIVING)).toBe(false);
    expect(spec.known.has(MODIFIED)).toBe(true);
  });

  test("a removed requirement is not in the delta; an unknown change has no spec", async () => {
    const removedOp = deltaOp({
      changeId: C1,
      itemId: LIVING,
      kind: "requirement",
      op: "remove",
      content: null,
    });
    const living = [requirement({ id: LIVING, capabilityId: CAP_A })];
    const spec = await changeSpecOf(changesOf(changeAt("plan")), {
      living: async () => living,
      preview: async () => [],
      delta: async () => [removedOp],
    }).of(C1);
    expect(spec).toMatchObject({ hasDelta: true, delta: [], capabilities: 1 });
    const unknown = await changeSpecOf(changesOf(undefined), {
      living: async () => [],
      preview: async () => [],
      delta: async () => [],
    }).of(C1);
    expect(unknown).toEqual({ hasDelta: false, known: new Map(), delta: [], capabilities: 0 });
  });
});

test("PlanGates maps gateApproved", async () => {
  const calls: unknown[] = [];
  const gates = planGatesOf({
    gateApproved: async (...args) => {
      calls.push(args);
      return true;
    },
  });
  expect(await gates.approved(C1, "plan", 2)).toBe(true);
  expect(calls).toEqual([[C1, "plan", 2]]);
});

test("unit exit check passes the change's phase to exitIssues", async () => {
  const issue: PlanIssue = { source: "units", code: "unit-not-done", message: "m", subject: "u1" };
  const queries: unknown[] = [];
  const check = unitsExitCheckOf({
    exitIssues: async (q) => {
      queries.push(q);
      return [issue];
    },
  });
  const phase = { id: "build", kind: "build", gate: "self", checks: ["x"] } as const;
  expect(await check.issues({ change: changeAt("build"), phase, iteration: 2 })).toEqual([issue]);
  expect(queries).toEqual([
    { changeId: C1, phase: { id: "build", kind: "build", checks: ["x"] }, iteration: 2 },
  ]);
});

describe("UnitWorkspace", () => {
  const ROOT = "/root";
  const CLONE = "/root/acme/api";
  const CHANGE_DIR = `${CLONE}/.worktrees/per-ip-cap`;
  const UNIT_DIR = `${CLONE}/.worktrees/per-ip-cap--form`;
  const REMOTE = "https://example.test/api.git";
  const ref: ChangeRef = { root: ROOT, owner: "acme", repo: "api", change: "per-ip-cap" };
  const refs: ChangeRefs = async (id) => (id === C1 ? { projectId: P1, ref } : undefined);

  async function world() {
    const git = new InMemoryGit();
    git.createRemote(REMOTE, { "a.txt": "a" });
    must(await git.clone(REMOTE, CLONE));
    must(
      await git.addWorktree(CLONE, {
        path: CHANGE_DIR,
        branch: "livespec/per-ip-cap",
        from: "main",
      }),
    );
    must(
      await git.addWorktree(CLONE, {
        path: UNIT_DIR,
        branch: "livespec/per-ip-cap--form",
        from: "livespec/per-ip-cap",
      }),
    );
    return git;
  }

  async function commit(git: InMemoryGit, dir: string, path: string, message: string) {
    must(await git.writeFiles(dir, [{ path, content: message }]));
    return must(
      await git.commitAll(dir, {
        message,
        trailers: [{ key: "Livespec-Unit", value: "per-ip-cap/form" }],
      }),
    ).sha;
  }

  const realWorkspace = {
    openUnit: async (r: UnitRef) =>
      ok({ path: `${CLONE}/.worktrees/${r.change}--${r.unit}`, branch: null, head: "h" }),
    mergeUnit: async () => ok({ sha: "m1" }),
    removeUnit: async () => ok(undefined),
    resolveCommit: async () => ok("c-head"),
  };

  test("commits walks first parents back to fromSha, skipping merges, oldest first", async () => {
    const git = await world();
    const start = must(await git.resolveRef(UNIT_DIR, "HEAD"));
    const first = await commit(git, UNIT_DIR, "b.txt", "first");
    await commit(git, CHANGE_DIR, "c.txt", "on change");
    must(await git.merge(UNIT_DIR, "livespec/per-ip-cap", { message: "merge change" }));
    const second = await commit(git, UNIT_DIR, "d.txt", "second");
    const ws = unitWorkspaceOf({ refs, workspace: realWorkspace, git });
    const listed = await ws.commits(C1, "form", start);
    expect(listed.ok && listed.value.map((c) => c.sha)).toEqual([first, second]);
    expect(listed.ok && listed.value[0]?.trailers).toEqual([
      { key: "Livespec-Unit", value: "per-ip-cap/form" },
    ]);
    const none = await ws.commits(C1, "form", second);
    expect(none.ok && none.value).toEqual([]);
  });

  test("commits fails when fromSha is not on the chain", async () => {
    const git = await world();
    const elsewhere = await commit(git, CHANGE_DIR, "c.txt", "on change");
    await commit(git, UNIT_DIR, "b.txt", "first");
    const ws = unitWorkspaceOf({ refs, workspace: realWorkspace, git });
    const listed = await ws.commits(C1, "form", elsewhere);
    expect(!listed.ok && listed.error.code).toBe("workspace-failed");
  });

  test("status: unit and change worktrees, dirty is not clean", async () => {
    const git = await world();
    const ws = unitWorkspaceOf({ refs, workspace: realWorkspace, git });
    const head = must(await git.resolveRef(UNIT_DIR, "HEAD"));
    expect(await ws.status(C1, "form")).toEqual(ok({ clean: true, head }));
    must(await git.writeFiles(CHANGE_DIR, [{ path: "x.txt", content: "x" }]));
    const change = await ws.status(C1);
    expect(change.ok && change.value.clean).toBe(false);
    const missing = await ws.status(C1, "nope");
    expect(!missing.ok && missing.error.code).toBe("workspace-failed");
    const unknown = await ws.status(idOf("change", "other"), "form");
    expect(!unknown.ok && unknown.error.code).toBe("workspace-failed");
  });

  test("isAncestor and changeHead on the change branch", async () => {
    const git = await world();
    const base = must(await git.resolveRef(CHANGE_DIR, "HEAD"));
    const unitHead = await commit(git, UNIT_DIR, "b.txt", "first");
    const ws = unitWorkspaceOf({ refs, workspace: realWorkspace, git });
    expect(await ws.isAncestor(C1, base)).toEqual(ok(true));
    expect(await ws.isAncestor(C1, unitHead)).toEqual(ok(false));
    const head = await ws.changeHead(C1);
    expect(head).toEqual(ok("c-head"));
  });

  test("open, merge and remove map the repo workspace", async () => {
    const git = await world();
    const calls: unknown[] = [];
    const fail = <C extends string>(code: C, details?: Record<string, unknown>) =>
      err(domainError(code, code, details));
    let merge: Async<{ sha: string }, "conflict" | "dirty" | "failed"> = Promise.resolve(
      ok({ sha: "m1" }),
    );
    const ws = unitWorkspaceOf({
      refs,
      git,
      workspace: {
        openUnit: async (r) => {
          calls.push(["open", r]);
          return ok({ path: UNIT_DIR, branch: "b", head: "h1" });
        },
        mergeUnit: async () => merge,
        removeUnit: async (r) => {
          calls.push(["remove", r]);
          return fail("dirty");
        },
        resolveCommit: async () => fail("not-found"),
      },
    });
    expect(await ws.open(C1, "form")).toEqual(ok({ head: "h1" }));
    expect(calls[0]).toEqual(["open", { ...ref, unit: "form" }]);
    expect(await ws.merge(C1, "form")).toEqual(ok({ sha: "m1" }));
    merge = Promise.resolve(fail("conflict", { paths: ["a.txt"] }));
    expect(await ws.merge(C1, "form")).toEqual(ok({ conflict: ["a.txt"] }));
    for (const code of ["dirty", "failed"] as const) {
      merge = Promise.resolve(fail(code));
      const merged = await ws.merge(C1, "form");
      expect(!merged.ok && merged.error.code).toBe("workspace-failed");
    }
    let refusal: unknown;
    await ws.remove(C1, "form").catch((error: unknown) => {
      refusal = error;
    });
    expect(calls[1]).toEqual(["remove", { ...ref, unit: "form" }]);
    expect(refusal instanceof Error && refusal.message).toBe("removeUnit failed: dirty");
    const head = await ws.changeHead(C1);
    expect(!head.ok && head.error.code).toBe("workspace-failed");
  });

  test("Worktree with a submodule is kept", async () => {
    const git = await world();
    await git.addSubmodule(UNIT_DIR, "lib");
    await git.initSubmodule(UNIT_DIR);
    const workspace = new RepoWorkspace({ git, logger: noopLogger, tracer: noopTracer });
    const ws = unitWorkspaceOf({ refs, workspace, git });
    const head = must(await git.resolveRef(UNIT_DIR, "HEAD"));
    expect(await ws.status(C1, "form")).toEqual(ok({ clean: true, head }));
    await expect(ws.remove(C1, "form")).rejects.toThrow("removeUnit failed: dirty");
    expect(must(await git.listWorktrees(CLONE)).map((w) => w.path)).toContain(UNIT_DIR);
    expect(must(await git.resolveRef(CLONE, "livespec/per-ip-cap--form"))).toBe(head);
  });
});

function must<T>(r: { ok: true; value: T } | { ok: false; error: { code: string } }): T {
  if (!r.ok) throw new Error(r.error.code);
  return r.value;
}

describe("VerifyRuns", () => {
  const ref: ChangeRef = { root: "/root", owner: "acme", repo: "api", change: "per-ip-cap" };
  const refs: ChangeRefs = async () => ({ projectId: P1, ref });
  const RUN: VerifyRunId = idOf("verify-run", "r1");

  const runOf = (patch: Partial<VerifyRun>): VerifyRun => ({
    id: RUN,
    projectId: P1,
    changeId: C1,
    targetKind: "unit",
    target: { kind: "unit", ref: { ...ref, unit: "form" } },
    command: "bun test",
    timeoutMs: UNIT_VERIFY_TIMEOUT_MS,
    state: "finished",
    outcome: "red",
    exitCode: 1,
    outputTail: "boom",
    startedAt: new Date(0),
    ...patch,
  });

  function runner(start: () => Async<VerifyRun, "invalid-request" | "busy" | "stopped">) {
    const calls = { start: [] as VerifyRunRequest[], cancel: [] as VerifyRunId[] };
    let finished: VerifyRun = runOf({});
    let release: () => void = () => {};
    const waiting = new Promise<void>((r) => (release = r));
    return {
      calls,
      finish(run: VerifyRun) {
        finished = run;
        release();
      },
      runner: {
        start: async (req: VerifyRunRequest) => {
          calls.start.push(req);
          return start();
        },
        wait: async () => {
          await waiting;
          return ok(finished);
        },
        cancel: async (id: VerifyRunId) => {
          calls.cancel.push(id);
          return ok(undefined);
        },
        list: async () => [] as VerifyRun[],
      },
    };
  }

  const noUnits = { units: async () => [] as readonly Unit[] };

  test("run starts with timeout 600000 and no session, then waits", async () => {
    const r = runner(async () => ok(runOf({ state: "running" })));
    const runs = verifyRunsOf({
      refs,
      runner: r.runner,
      units: noUnits,
      knownSecrets: () => [],
      logger: noopLogger,
    });
    const pending = runs.run({
      projectId: P1,
      changeId: C1,
      target: { kind: "unit", unit: "form" },
      command: "bun test",
    });
    r.finish(runOf({ outcome: "red", exitCode: 1, outputTail: "boom" }));
    expect(await pending).toEqual({ runId: RUN, outcome: "red", exitCode: 1, outputTail: "boom" });
    expect(r.calls.start).toEqual([
      {
        projectId: P1,
        changeId: C1,
        target: { kind: "unit", ref: { ...ref, unit: "form" } },
        command: "bun test",
        timeoutMs: 600_000,
      },
    ]);
    const change = runner(async () => ok(runOf({ state: "running" })));
    const changeRuns = verifyRunsOf({
      refs,
      runner: change.runner,
      units: noUnits,
      knownSecrets: () => [],
      logger: noopLogger,
    });
    const changeRun = changeRuns.run({
      projectId: P1,
      changeId: C1,
      target: { kind: "change" },
      command: "c",
    });
    change.finish(
      runOf({ outcome: "cannot-run", reason: "timeout", exitCode: null, outputTail: "" }),
    );
    expect(await changeRun).toEqual({
      runId: RUN,
      outcome: "cannot-run",
      exitCode: null,
      reason: "timeout",
      outputTail: "",
    });
    expect(change.calls.start[0]?.target).toEqual({ kind: "change", ref });
  });

  test("busy, stopped and invalid-request on run are cannot-run spawn-error", async () => {
    for (const code of ["busy", "stopped", "invalid-request"] as const) {
      const r = runner(async () => err(domainError(code, code)));
      const runs = verifyRunsOf({
        refs,
        runner: r.runner,
        units: noUnits,
        knownSecrets: () => [],
        logger: noopLogger,
      });
      const result = await runs.run({
        projectId: P1,
        changeId: C1,
        target: { kind: "change" },
        command: "c",
      });
      expect(result).toMatchObject({
        outcome: "cannot-run",
        reason: "spawn-error",
        outputTail: "",
      });
    }
  });

  test("abort cancels the run", async () => {
    const r = runner(async () => ok(runOf({ state: "running" })));
    const runs = verifyRunsOf({
      refs,
      runner: r.runner,
      units: noUnits,
      knownSecrets: () => [],
      logger: noopLogger,
    });
    const controller = new AbortController();
    const pending = runs.run({
      projectId: P1,
      changeId: C1,
      target: { kind: "change" },
      command: "c",
      signal: controller.signal,
    });
    await Bun.sleep(0);
    controller.abort();
    await Bun.sleep(0);
    expect(r.calls.cancel).toEqual([RUN]);
    r.finish(runOf({ outcome: "cannot-run", reason: "cancelled", outputTail: "" }));
    expect(await pending).toMatchObject({ outcome: "cannot-run", reason: "cancelled" });
  });

  test("a rejecting cancel is logged with the run id and does not reject the run", async () => {
    const r = runner(async () => ok(runOf({ state: "running" })));
    r.runner.cancel = async () => {
      throw new Error("cancel down");
    };
    const warns: { msg: string; fields?: unknown }[] = [];
    const logger = {
      ...noopLogger,
      warn: (msg: string, fields?: unknown) => void warns.push({ msg, fields }),
    };
    const runs = verifyRunsOf({
      refs,
      runner: r.runner,
      units: noUnits,
      knownSecrets: () => [],
      logger,
    });
    const controller = new AbortController();
    const pending = runs.run({
      projectId: P1,
      changeId: C1,
      target: { kind: "change" },
      command: "c",
      signal: controller.signal,
    });
    await Bun.sleep(0);
    controller.abort();
    await Bun.sleep(0);
    r.finish(runOf({ outcome: "cannot-run", reason: "cancelled", outputTail: "" }));
    expect(await pending).toMatchObject({ outcome: "cannot-run", reason: "cancelled" });
    expect(warns).toEqual([
      { msg: "verify run cancel failed", fields: { runId: RUN, errorName: "Error" } },
    ]);
  });

  test("startBase starts a base run; busy counts as started, other refusals reject", async () => {
    const busy = runner(async () => err(domainError("busy", "busy")));
    const runs = verifyRunsOf({
      refs,
      runner: busy.runner,
      units: noUnits,
      knownSecrets: () => [],
      logger: noopLogger,
    });
    await runs.startBase({ projectId: P1, changeId: C1, unit: "form", base: "b1", command: "c" });
    expect(busy.calls.start[0]).toEqual({
      projectId: P1,
      changeId: C1,
      target: { kind: "base", ref, unit: "form", base: "b1" },
      command: "c",
      timeoutMs: 600_000,
    });
    const stopped = runner(async () => err(domainError("stopped", "stopped")));
    const refused = verifyRunsOf({
      refs,
      runner: stopped.runner,
      units: noUnits,
      knownSecrets: () => [],
      logger: noopLogger,
    });
    await expect(
      refused.startBase({ projectId: P1, changeId: C1, unit: "form", base: "b1", command: "c" }),
    ).rejects.toThrow();
  });

  test("list maps runs; a base run reports the unit command its redacted command matches", async () => {
    const secret = "s3cret";
    const unitCommand = `TOKEN=${secret} bun test`;
    const unit = { name: "form", contract: { verify: unitCommand } } as unknown as Unit;
    const listed: VerifyRun[] = [
      runOf({
        id: idOf("verify-run", "b1"),
        targetKind: "base",
        target: { kind: "base", ref, unit: "form", base: "main" },
        baseSha: "sha-1",
        command: "TOKEN=[redacted] bun test",
        outcome: "red",
      }),
      runOf({
        id: idOf("verify-run", "b2"),
        targetKind: "base",
        target: { kind: "base", ref, unit: "form", base: "main" },
        baseSha: "sha-1",
        command: "other",
        state: "running",
      }),
      runOf({
        id: idOf("verify-run", "c1"),
        targetKind: "change",
        target: { kind: "change", ref },
      }),
    ];
    const runs = verifyRunsOf({
      refs,
      runner: { ...runner(async () => ok(runOf({}))).runner, list: async () => listed },
      units: { units: async () => [unit] },
      knownSecrets: () => [secret],
      logger: noopLogger,
    });
    expect(await runs.list(C1)).toEqual([
      {
        runId: idOf("verify-run", "b1"),
        unit: "form",
        kind: "base",
        baseSha: "sha-1",
        command: unitCommand,
        state: "finished",
        result: {
          runId: idOf("verify-run", "b1"),
          outcome: "red",
          exitCode: 1,
          outputTail: "boom",
        },
      },
      {
        runId: idOf("verify-run", "b2"),
        unit: "form",
        kind: "base",
        baseSha: "sha-1",
        command: "other",
        state: "running",
      },
      {
        runId: idOf("verify-run", "c1"),
        kind: "change",
        command: "bun test",
        state: "finished",
        result: {
          runId: idOf("verify-run", "c1"),
          outcome: "red",
          exitCode: 1,
          outputTail: "boom",
        },
      },
    ]);
  });
});

describe("UnitRequests", () => {
  async function world(change: Change = changeAt("build")) {
    const store = await createTestStore<AppDatabase>({
      modules: [changesMigrations, requestsMigrations],
    });
    await sqliteChangeRepositories(store.db).insert(change);
    const clock = new ManualClock(new Date(0));
    const requests = unitRequestsOf({
      store: store.db,
      clock,
      requests: {
        repos: sqliteRequestRepositories,
        clock,
        ids: new SequentialIdGenerator(),
        tracer: noopTracer,
      },
    });
    return {
      requests,
      stored: (key: string) => sqliteRequestRepositories(store.db).byKey(P1, key),
      byId: (id: RequestId) => sqliteRequestRepositories(store.db).get(id),
      /** Stores the approved Plan gate of the phase iteration `changeAt("plan")` is in. */
      approvePlanGate: () =>
        sqliteRequestRepositories(store.db).insert(
          requestOf("plan-gate", {
            projectId: P1,
            kind: "plan-gate",
            subject: { kind: "change", changeId: C1 },
            origin: { phaseId: "plan", phaseKind: "plan", iteration: 2 },
            state: {
              stage: "answered",
              answer: {
                optionId: "approve",
                notes: "",
                comments: [],
                actor: "user",
                at: new Date(0),
              },
            },
          }),
          roundOf(),
        ),
      [Symbol.asyncDispose]: () => store.dispose(),
    };
  }

  test("the plan guard reads the phase and the approval inside its transaction", async () => {
    const stateIn = async (change: Change) => {
      await using w = await world(change);
      const { value } = await w.requests.transact((_unit, _open, guard) => guard.state(C1));
      return value;
    };
    expect(await stateIn(changeAt("plan"))).toBe("writable");
    expect(await stateIn(changeAt("build"))).toBe("left-plan");
  });

  test("the plan guard tells a closed and a paused change apart from one that left plan", async () => {
    const stateIn = async (change: Change) => {
      await using w = await world(change);
      return (await w.requests.transact((_unit, _open, guard) => guard.state(C1))).value;
    };
    expect(await stateIn(changeAt("plan", { closed: true }))).toBe("closed");
    expect(await stateIn(changeAt("plan", { paused: true }))).toBe("paused");
  });

  test("the plan guard answers approved once the gate of the iteration is", async () => {
    await using w = await world(changeAt("plan"));
    const state = async () =>
      (await w.requests.transact((_unit, _open, guard) => guard.state(C1))).value;
    await w.approvePlanGate();
    expect(await state()).toBe("approved");
  });

  const edit = {
    projectId: P1,
    changeId: C1,
    unitId: U1,
    unitName: "form",
    op: "edit",
    reason: "the verify command is wrong",
    sessionId: S1,
    key: "amend:c1:form:1",
    unitVersion: 7,
  } as const;
  const add = {
    projectId: P1,
    changeId: C1,
    unitName: "extra",
    op: "add",
    reason: "missing unit",
    key: "amend:c1:extra:1",
  } as const;
  const stuck = {
    projectId: P1,
    changeId: C1,
    unitId: U1,
    unitName: "form",
    rounds: 5,
    key: "stuck:u1:0",
    unitVersion: 7,
  };

  test("openAmendment opens an amendment with approve/reject, change and unit evidence, the change origin", async () => {
    await using w = await world();
    const { value: id, events } = await w.requests.transact((_unit, open) =>
      open.openAmendment(edit),
    );
    const stored = await w.stored(edit.key);
    expect(id).toEqual(ok(stored!.id));
    expect(events).toMatchObject([{ type: "request.opened", payload: { requestId: stored!.id } }]);
    expect(stored).toMatchObject({
      projectId: P1,
      kind: "amendment",
      subject: { kind: "change", changeId: C1, unitId: U1 },
      origin: { phaseId: "build", phaseKind: "build", iteration: 2, unitId: U1, sessionId: S1 },
      asker: S1,
      content: {
        evidence: [
          { kind: "change", id: C1, version: 4 },
          { kind: "unit", id: U1, version: 7 },
        ],
        options: [{ id: "approve" }, { id: "reject" }],
        ifNotAnswered: { blocking: true },
      },
    });
    expect(stored?.content.ask).toContain("form");
    expect(stored?.content.whyNow).toBe("the verify command is wrong");
  });

  test("openAmendment of an add is about the change", async () => {
    await using w = await world();
    await w.requests.transact((_unit, open) => open.openAmendment(add));
    const stored = await w.stored(add.key);
    expect(stored?.subject).toEqual({ kind: "change", changeId: C1 });
    expect(stored?.content.evidence).toEqual([{ kind: "change", id: C1, version: 4 }]);
  });

  test("raiseStuck opens a stuck request with continue/stop, idempotent by key", async () => {
    await using w = await world();
    const { value: first } = await w.requests.transact((_unit, open) => open.raiseStuck(stuck));
    const { value: again } = await w.requests.transact((_unit, open) => open.raiseStuck(stuck));
    expect(again).toBe(first);
    expect(await w.stored(stuck.key)).toMatchObject({
      id: first,
      kind: "stuck",
      subject: { kind: "change", changeId: C1, unitId: U1 },
      origin: { phaseId: "build", phaseKind: "build", iteration: 2, unitId: U1 },
      content: {
        ask: "Unit form is stuck after 5 fix rounds",
        evidence: [
          { kind: "change", id: C1, version: 4 },
          { kind: "unit", id: U1, version: 7 },
        ],
        options: [{ id: "continue" }, { id: "stop" }],
        ifNotAnswered: { blocking: true },
      },
    });
  });

  test("withdrawStuck withdraws an open request and leaves a closed one", async () => {
    await using w = await world();
    const { value: id } = await w.requests.transact((_unit, open) => open.raiseStuck(stuck));
    const withdraw = (requestId: RequestId) =>
      w.requests.transact((_unit, open) =>
        open.withdrawStuck(requestId, "the unit is no longer stuck"),
      );
    expect((await withdraw(id)).events).toMatchObject([
      { type: "request.withdrawn", payload: { requestId: id } },
    ]);
    const closed = await w.byId(id);
    expect(closed?.state).toMatchObject({
      stage: "withdrawn",
      reason: "the unit is no longer stuck",
    });
    expect((await withdraw(id)).events).toEqual([]);
    expect((await withdraw(idOf("request", "unknown"))).events).toEqual([]);
    expect(await w.byId(id)).toEqual(closed);
  });

  test("work that throws after opening leaves no request", async () => {
    await using w = await world();
    const failed = w.requests.transact(async (_unit, open) => {
      await open.openAmendment(edit);
      await open.raiseStuck(stuck);
      throw new Error("down");
    });
    await expect(failed).rejects.toThrow("down");
    expect(await w.stored(edit.key)).toBeUndefined();
    expect(await w.stored(stuck.key)).toBeUndefined();
  });

  test("a change that is not started refuses an amendment and rejects a Stuck request", async () => {
    await using w = await world(changeAt(undefined));
    const { value } = await w.requests.transact((_unit, open) => open.openAmendment(edit));
    expect(!value.ok && value.error.code).toBe("invalid-request");
    await expect(w.requests.transact((_unit, open) => open.raiseStuck(stuck))).rejects.toThrow(
      "not started",
    );
    expect(await w.stored(edit.key)).toBeUndefined();
  });

  test("a request the requests rules refuse is invalid-request or a rejection", async () => {
    await using w = await world();
    const { value } = await w.requests.transact((_unit, open) =>
      open.openAmendment({ ...edit, reason: "" }),
    );
    expect(!value.ok && value.error.code).toBe("invalid-request");
    await expect(
      w.requests.transact((_unit, open) => open.raiseStuck({ ...stuck, key: "" })),
    ).rejects.toThrow("refused");
  });
});

describe("BuildModeAdvisor", () => {
  const req = {
    projectId: P1,
    changeId: C1,
    unitId: U1,
    difficulty: "low",
    tags: ["frontend"],
    unitCount: 1,
  } as const;
  const session = { model: MAIN_MODEL } as unknown as SessionRecord;
  const ids = { projectId: P1, changeId: C1, unitId: U1 };
  const MSG = "build mode decider failed, using the rules";
  const fallback = { buildMode: "inline" as const, source: "rules" as const };

  function recordingWarn() {
    const logs: { msg: string; fields?: unknown }[] = [];
    return { logs, warn: (msg: string, fields?: unknown) => logs.push({ msg, fields }) };
  }

  function answering(failedEntries: readonly string[]) {
    return {
      decideBuildMode: async () =>
        ok({
          value: { buildMode: "inline" as const, reason: "rules: x" },
          source: "rules" as const,
          entry: "rules",
          failedEntries,
          recordId: "d1",
        }),
    };
  }

  function deps(
    answer: "decider" | "fail",
    change: Change = changeAt("plan", { mainSession: S1 }),
  ) {
    const calls: { req: unknown; ctx: DecisionContext; rules: () => unknown }[] = [];
    const logger = recordingWarn();
    return {
      calls,
      logs: logger.logs,
      deps: {
        logger,
        deciders: {
          decideBuildMode: async (
            r: Parameters<
              Parameters<typeof buildModeAdvisorOf>[0]["deciders"]["decideBuildMode"]
            >[0],
            ctx: DecisionContext,
            rules: () => { buildMode: "inline" | "subagent"; reason: string },
          ) => {
            calls.push({ req: r, ctx, rules });
            if (answer === "fail") return err(domainError("store-failed", "x"));
            return ok({
              value: { buildMode: "subagent" as const, reason: "decided" },
              source: "decider" as const,
              entry: "e1",
              failedEntries: [],
              recordId: "d1",
            });
          },
        },
        changes: changesOf(change),
        mains: {
          current: async () =>
            change.state.stage === "started" && change.state.mainSessionOpened ? S1 : undefined,
        },
        projects: projectsOf(),
        sessions: { find: async (id: typeof S1) => (id === S1 ? session : undefined) },
        pools: { offeredEfforts: async () => ["low", "high"] as const },
      },
    };
  }

  test("sends the project's context and the main session's model", async () => {
    const d = deps("decider");
    expect(await buildModeAdvisorOf(d.deps).decide(req)).toEqual({
      buildMode: "subagent",
      source: "decider",
    });
    const call = d.calls[0];
    expect(call?.req).toMatchObject({
      unitId: U1,
      difficulty: "low",
      tags: ["frontend"],
      unitCount: 1,
      mainModel: MAIN_MODEL,
      mainContextUsage: 0,
    });
    expect(call?.ctx).toMatchObject({
      projectId: P1,
      changeId: C1,
      mode: "premium",
      riskSignals: [],
      supportedEfforts: ["low", "high"],
    });
    expect(call?.rules()).toMatchObject({ buildMode: "inline" });
  });

  test("falls back to rules (auto, round 0, no context, fit 1) and the orchestrator model", async () => {
    const d = deps("fail", changeAt("plan"));
    expect(await buildModeAdvisorOf(d.deps).decide(req)).toEqual({
      buildMode: "inline",
      source: "rules",
    });
    expect(d.calls[0]?.req).toMatchObject({ mainModel: ORCH_MODEL, mainContextUsage: 0 });
    const many = deps("fail");
    expect(await buildModeAdvisorOf(many.deps).decide({ ...req, unitCount: 3 })).toEqual({
      buildMode: "subagent",
      source: "rules",
    });
  });

  test("never rejects: a throwing decider list falls back to rules", async () => {
    const d = deps("decider");
    const advisor = buildModeAdvisorOf({
      ...d.deps,
      deciders: {
        decideBuildMode: async () => {
          throw new Error("boom");
        },
      },
    });
    expect(await advisor.decide({ ...req, difficulty: "high" })).toEqual({
      buildMode: "subagent",
      source: "rules",
    });
  });

  test("Failing decider is logged", async () => {
    const d = deps("decider");
    const advisor = buildModeAdvisorOf({
      ...d.deps,
      deciders: {
        decideBuildMode: async () => {
          throw new Error("s3cret");
        },
      },
    });
    expect(await advisor.decide({ ...req, difficulty: "high" })).toEqual({
      buildMode: "subagent",
      source: "rules",
    });
    expect(d.logs).toEqual([{ msg: MSG, fields: { ...ids, code: "threw", error: "Error" } }]);
    expect(JSON.stringify(d.logs)).not.toContain("s3cret");
  });

  test("Refused decision is logged", async () => {
    const d = deps("fail");
    expect(await buildModeAdvisorOf(d.deps).decide(req)).toEqual(fallback);
    expect(d.logs).toEqual([{ msg: MSG, fields: { ...ids, code: "store-failed" } }]);
  });

  test("Refused project is logged", async () => {
    const d = deps("decider");
    const advisor = buildModeAdvisorOf({
      ...d.deps,
      projects: { get: async () => err(domainError("project-not-found", "x")) },
    });
    expect(await advisor.decide(req)).toEqual(fallback);
    expect(d.calls).toEqual([]);
    expect(d.logs).toEqual([{ msg: MSG, fields: { ...ids, code: "project-not-found" } }]);
  });

  test("Every decider failed is logged with the failed entries", async () => {
    const d = deps("decider");
    const advisor = buildModeAdvisorOf({ ...d.deps, deciders: answering(["e1", "e2"]) });
    expect(await advisor.decide(req)).toEqual(fallback);
    expect(d.logs).toEqual([
      { msg: MSG, fields: { ...ids, code: "no-answer", failedEntries: ["e1", "e2"] } },
    ]);
  });

  test("No decider enabled is not logged", async () => {
    const d = deps("decider");
    const advisor = buildModeAdvisorOf({ ...d.deps, deciders: answering([]) });
    expect(await advisor.decide(req)).toEqual(fallback);
    expect(d.logs).toEqual([]);
  });
});

describe("ChangeRefs", () => {
  test("builds the change ref from the clone path; unknown change or project is undefined", async () => {
    const refs = changeRefsOf(changesOf(changeAt("build")), projectsOf());
    expect(await refs(C1)).toEqual({
      projectId: P1,
      ref: { root: "/root", owner: "acme", repo: "api", change: "per-ip-cap" },
    });
    expect(await changeRefsOf(changesOf(undefined), projectsOf())(C1)).toBeUndefined();
    const noProject = { get: async () => err(domainError("project-not-found", "p")) };
    expect(await changeRefsOf(changesOf(changeAt("build")), noProject)(C1)).toBeUndefined();
  });
});
