import { describe, expect, test } from "bun:test";
import type { PhaseExitCheck } from "@livespec/changes";
import { FakeMainSessions } from "@livespec/changes/fakes";
import {
  idOf,
  type ChangeId,
  type DocId,
  type ProjectId,
  type VerifyOutcome,
  type VerifyPort,
} from "@livespec/contracts";
import {
  InMemoryEventBus,
  InMemoryGit,
  ManualClock,
  noopLogger,
  noopTracer,
  SequentialIdGenerator,
} from "@livespec/contracts/fakes";
import type { Scope } from "@livespec/di";
import { fakeForgeAdapters } from "@livespec/forge/testing";
import { installBundledPacks } from "@livespec/packs";
import { verifyMigrations } from "@livespec/repo-git";
import { sessionsMigrations } from "@livespec/session-pool";
import { file, skillMd } from "@livespec/skills/testing";
import { createTestStore } from "@livespec/store/testing";
import {
  AppSettingsToken,
  ChangesToken,
  DurableDocsToken,
  EventBusToken,
  PacksToken,
  ProjectsToken,
  ReferenceSearchToken,
  RepoWorkspaceToken,
  UnitsToken,
  type AppDatabase,
} from "../../../apps/web/src/lib/server/composition/tokens.ts";
import { startRequests } from "../../../apps/web/src/lib/server/composition/wire-requests.ts";
import { startUnits } from "../../../apps/web/src/lib/server/composition/wire-units.ts";
import { wireApp } from "../../../apps/web/src/lib/server/composition/wire.ts";
import { MODULES } from "../support/app-modules.ts";
import { until } from "../support/sessions.ts";
import { verifyFakes } from "./verify-fakes.ts";

const REMOTE = "https://example.test/acme/api.git";
const VERIFY = "bun test src/form.test.ts";

/** Self-gated define, plan (only the red-on-base check), build and review phases. */
const UNITS_MANIFEST = `name: units
phases:
${[
  ["define", "specify", "[]"],
  ["plan", "plan", "[verify-red-on-base]"],
  ["build", "build", "[]"],
  ["review", "review", "[]"],
]
  .map(
    ([id, kind, checks]) => `  - id: ${id}
    kind: ${kind}
    gate: self
    checks: ${checks}
    skills:
      main:
        required: [a]
        optional: []
    subagents: []
    fragments: {}`,
  )
  .join("\n")}
loops: {}
limits: {}
`;

/** A Verify port that answers every command with the current outcome, wherever it runs. */
class SwitchableVerify implements VerifyPort {
  outcome: "red" | "green" = "red";
  async run(): Promise<VerifyOutcome> {
    return this.outcome === "green"
      ? { kind: "green", exitCode: 0, durationMs: 1, outputTail: "" }
      : { kind: "red", exitCode: 1, signal: null, durationMs: 1, outputTail: "1 failing" };
  }
}

type World = {
  app: Scope;
  projectId: ProjectId;
  verify: SwitchableVerify;
  dispose(): Promise<void>;
};

async function setup(opts: { unitsExitCheck?: PhaseExitCheck } = {}): Promise<World> {
  const ts = await createTestStore<AppDatabase>({
    modules: [...MODULES, sessionsMigrations, verifyMigrations],
  });
  const git = new InMemoryGit();
  git.createRemote(REMOTE, { "README.md": "x" });
  const verify = new SwitchableVerify();
  const app = wireApp({
    bus: new InMemoryEventBus(),
    store: ts.db,
    clock: new ManualClock(new Date(0)),
    ids: new SequentialIdGenerator(),
    logger: noopLogger,
    tracer: noopTracer,
    forge: fakeForgeAdapters(),
    git,
    ...verifyFakes(),
    verify,
    skills: { root: "/tmp/livespec-skills-unused", home: "/home/u" },
    mainSessions: new FakeMainSessions(),
    ...opts,
  });
  startRequests(app);
  startUnits(app);
  await app.resolve(AppSettingsToken).ensure("/home/u");
  await installBundledPacks(app.resolve(PacksToken));
  const installed = await app.resolve(PacksToken).install({
    source: { kind: "git", url: "https://example.test/units.git", ref: "main" },
    snapshot: {
      revision: "r1",
      files: [file("manifest.yaml", UNITS_MANIFEST), file("skills/a/SKILL.md", skillMd("a"))],
    },
  });
  if (!installed.ok) throw new Error(installed.error.code);
  const projects = app.resolve(ProjectsToken);
  const added = await projects.add({
    repo: { forge: "github", host: "github.com", owner: "acme", name: "api" },
    integrationBranch: "main",
    connection: "conn-1",
    orchestratorModel: { agentId: idOf("agent", "agent-1"), modelId: "m-1" },
  });
  if (!added.ok) throw new Error(added.error.code);
  const switched = await projects.changeSettings(added.value.id, 1, { workflowPack: "units" });
  if (!switched.ok) throw new Error(switched.error.code);
  const cloned = await git.clone(REMOTE, added.value.clonePath);
  if (!cloned.ok) throw new Error(cloned.error.code);
  return {
    app,
    projectId: added.value.id,
    verify,
    dispose: async () => {
      await app.dispose();
      await ts.dispose();
    },
  };
}

/** A started change in `plan` with one delta requirement and its worktree open. */
async function changeInPlan(w: World): Promise<{ changeId: ChangeId; requirementId: DocId }> {
  const changes = w.app.resolve(ChangesToken);
  const created = await changes.create(
    { projectId: w.projectId, base: "per-ip-cap", context: { summary: "Cap per IP" } },
    "user",
  );
  if (!created.ok) throw new Error(created.error.code);
  const changeId = created.value.id;
  const started = await changes.start(changeId, "user");
  if (!started.ok) throw new Error(started.error.code);
  const requirementId = await writeRequirement(w, changeId);
  await openChangeWorktree(w);
  const moved = await changes.nextPhase(changeId, "user");
  if (!moved.ok) throw new Error(moved.error.code);
  return { changeId, requirementId };
}

async function writeRequirement(w: World, changeId: ChangeId): Promise<DocId> {
  const docs = w.app.resolve(DurableDocsToken);
  const cap = await docs.writeDelta({
    projectId: w.projectId,
    changeId,
    op: "add",
    kind: "capability",
    content: { name: "rate-limit", purpose: "Caps requests.", paths: ["src/**"] },
  });
  if (!cap.ok) throw new Error(cap.error.code);
  const req = await docs.writeDelta({
    projectId: w.projectId,
    changeId,
    op: "add",
    kind: "requirement",
    content: {
      capabilityId: cap.value.itemId,
      name: "Per-IP cap",
      text: "It SHALL cap.",
      // oxlint-disable-next-line unicorn/no-thenable -- Scenario.then is part of the contract
      scenarios: [{ name: "Over cap", when: ["a client exceeds"], then: ["it is refused"] }],
    },
  });
  if (!req.ok) throw new Error(req.error.code);
  return req.value.itemId;
}

async function openChangeWorktree(w: World): Promise<void> {
  const project = await w.app.resolve(ProjectsToken).get(w.projectId);
  if (!project.ok) throw new Error(project.error.code);
  const clone = project.value.clonePath;
  const root = clone.slice(0, clone.length - "/acme/api".length);
  const opened = await w.app
    .resolve(RepoWorkspaceToken)
    .openChange({ root, owner: "acme", repo: "api", change: "per-ip-cap" }, { from: "main" });
  if (!opened.ok) throw new Error(opened.error.code);
}

/** Writes unit `form` and waits for its base run to finish. */
async function writeForm(w: World, changeId: ChangeId, requirementId: DocId) {
  const units = w.app.resolve(UnitsToken);
  const written = await units.writePlan(
    changeId,
    [
      {
        name: "form",
        difficulty: "low",
        covers: [requirementId],
        scenarios: [{ requirementId, name: "Over cap" }],
        files: ["src/form.ts"],
        depends: [],
        verify: VERIFY,
      },
    ],
    { actor: "agent" },
  );
  if (!written.ok) throw new Error(written.error.code);
  await until(
    async () => (await units.listUnits(changeId)).units[0]?.baseRun.state === "finished",
    "base run finished",
  );
}

describe("units composition", () => {
  test("Unit item source feeds the index", async () => {
    const w = await setup();
    try {
      const { changeId, requirementId } = await changeInPlan(w);
      await writeForm(w, changeId, requirementId);
      const found = await w.app.resolve(ReferenceSearchToken).search(w.projectId, "unit:form");
      expect(found.map((r) => [r.kind, r.title])).toEqual([["unit", "form"]]);
    } finally {
      await w.dispose();
    }
  }, 10_000);

  test("Change item source feeds the index", async () => {
    const w = await setup();
    try {
      const created = await w.app
        .resolve(ChangesToken)
        .create(
          { projectId: w.projectId, base: "per-ip-cap", context: { summary: "Cap per IP" } },
          "user",
        );
      if (!created.ok) throw new Error(created.error.code);
      const found = await w.app.resolve(ReferenceSearchToken).search(w.projectId, "per-ip");
      expect(found.map((r) => [r.kind, r.title])).toEqual([["change", "per-ip-cap"]]);
    } finally {
      await w.dispose();
    }
  }, 10_000);

  test("Green on base fails the plan check", async () => {
    const w = await setup();
    try {
      w.verify.outcome = "green";
      const { changeId, requirementId } = await changeInPlan(w);
      await writeForm(w, changeId, requirementId);
      const refused = await w.app.resolve(ChangesToken).nextPhase(changeId, "user");
      expect(!refused.ok && refused.error.code).toBe("phase-incomplete");
      expect(!refused.ok && refused.error.details?.["issues"]).toMatchObject([
        { source: "units", code: "green-on-base" },
      ]);
    } finally {
      await w.dispose();
    }
  }, 10_000);

  test("Leaving plan locks the plan, then the unit exit check is bound", async () => {
    const w = await setup();
    try {
      const { changeId, requirementId } = await changeInPlan(w);
      await writeForm(w, changeId, requirementId);
      const changes = w.app.resolve(ChangesToken);
      const moved = await changes.nextPhase(changeId, "user");
      if (!moved.ok) throw new Error(moved.error.code);
      const units = w.app.resolve(UnitsToken);
      await until(async () => (await units.listUnits(changeId)).plan?.lock !== undefined, "lock");
      expect((await units.listUnits(changeId)).plan?.lock).toMatchObject({ phaseId: "build" });
      const unit = (await units.listUnits(changeId)).units[0];
      const refused = await changes.nextPhase(changeId, "user");
      expect(!refused.ok && refused.error.code).toBe("phase-incomplete");
      expect(!refused.ok && refused.error.details?.["issues"]).toEqual([
        {
          source: "units",
          code: "unit-not-done",
          message: "unit form is ready",
          subject: unit?.id,
        },
      ]);
    } finally {
      await w.dispose();
    }
  }, 10_000);

  test("Units exit check can be replaced", async () => {
    const passing = await setup({ unitsExitCheck: { issues: async () => [] } });
    const real = await setup();
    try {
      for (const [w, expected] of [
        [passing, true],
        [real, false],
      ] as const) {
        w.verify.outcome = "green";
        const { changeId, requirementId } = await changeInPlan(w);
        await writeForm(w, changeId, requirementId);
        const moved = await w.app.resolve(ChangesToken).nextPhase(changeId, "user");
        expect(moved.ok).toBe(expected);
        if (!moved.ok) expect(moved.error.code).toBe("phase-incomplete");
      }
    } finally {
      await passing.dispose();
      await real.dispose();
    }
  }, 10_000);

  test("Disposing the app removes the lifecycle subscriptions", async () => {
    const w = await setup();
    const bus = w.app.resolve(EventBusToken);
    const units = w.app.resolve(UnitsToken);
    try {
      const { changeId, requirementId } = await changeInPlan(w);
      await writeForm(w, changeId, requirementId);
      const before = (await units.listUnits(changeId)).plan;
      await w.app.dispose();
      const report = await bus.publish([
        {
          id: idOf("event", "after-dispose"),
          type: "change.phase-entered",
          occurredAt: new Date(0),
          projectId: w.projectId,
          payload: { changeId, phaseId: "build", phaseKind: "build" },
        },
      ]);
      expect(report.failures).toEqual([]);
      // A live subscription would try to lock on the closed store and be reported as a failure.
      expect(before?.lock).toBeUndefined();
    } finally {
      await w.dispose();
    }
  }, 10_000);
});
