import type { PhaseExitCheck } from "@livespec/changes";
import { FakeMainSessions } from "@livespec/changes/fakes";
import {
  type BuildMode,
  type CapabilityTag,
  type Difficulty,
  idOf,
  type ChangeId,
  type DocId,
  type ProjectId,
  type UnitId,
  type VerifyOutcome,
  type VerifyPort,
  type VerifyRequest,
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
import { unitPath, verifyMigrations, type ChangeRef } from "@livespec/repo-git";
import { sessionsMigrations } from "@livespec/session-pool";
import { file, skillMd } from "@livespec/skills/testing";
import { openStore, type ModuleMigrations } from "@livespec/store";
import { createTestStore } from "@livespec/store/testing";
import {
  AppSettingsToken,
  ChangesToken,
  DurableDocsToken,
  PacksToken,
  ProjectsToken,
  RepoWorkspaceToken,
  UnitsToken,
  type AppDatabase,
  type Store,
} from "../../../../apps/web/src/lib/server/composition/tokens.ts";
import { startRequests } from "../../../../apps/web/src/lib/server/composition/wire-requests.ts";
import { startUnits } from "../../../../apps/web/src/lib/server/composition/wire-units.ts";
import { wireApp } from "../../../../apps/web/src/lib/server/composition/wire.ts";
import { MODULES } from "../../support/app-modules.ts";
import { until } from "../../support/sessions.ts";
import { verifyFakes } from "../verify-fakes.ts";

const REMOTE = "https://example.test/acme/api.git";
export const VERIFY = "bun test src/form.test.ts";

type PackOptions = {
  readonly loops?: Readonly<Record<string, number>>;
  /** Checks of the review phase; none by default. */
  readonly reviewChecks?: readonly string[];
  /** Gate of the plan phase; `self` by default. */
  readonly planGate?: "human" | "escalating";
};

/** Self-gated define, plan (only the red-on-base check), build and review phases. */
const unitsManifest = ({ loops = {}, reviewChecks = [], planGate }: PackOptions) => `name: units
phases:
${[
  ["define", "specify", "[]"],
  ["plan", "plan", "[verify-red-on-base]"],
  ["build", "build", "[]"],
  ["review", "review", `[${reviewChecks.join(", ")}]`],
]
  .map(
    ([id, kind, checks]) => `  - id: ${id}
    kind: ${kind}
    gate: ${id === "plan" ? (planGate ?? "self") : "self"}
    checks: ${checks}
    skills:
      main:
        required: [a]
        optional: []
    subagents: []
    fragments: {}`,
  )
  .join("\n")}
loops: ${JSON.stringify(loops)}
limits: {}
`;

/** A Verify port that answers every command with the current outcome, wherever it runs. */
export class SwitchableVerify implements VerifyPort {
  outcome: "red" | "green" = "red";
  /** Runs while the next command is still running, with the signal that cancels it, then is dropped. */
  duringNextRun: ((signal?: AbortSignal) => Promise<void>) | undefined;
  async run(req?: VerifyRequest): Promise<VerifyOutcome> {
    const during = this.duringNextRun;
    this.duringNextRun = undefined;
    await during?.(req?.signal);
    return this.outcome === "green"
      ? { kind: "green", exitCode: 0, durationMs: 1, outputTail: "" }
      : { kind: "red", exitCode: 1, signal: null, durationMs: 1, outputTail: "1 failing" };
  }
}

export type World = {
  app: Scope;
  storePath: string;
  bus: InMemoryEventBus;
  git: InMemoryGit;
  projectId: ProjectId;
  verify: SwitchableVerify;
  ids: SequentialIdGenerator;
  /** Kept across `reopen`, as the pool's sessions are kept in the store. */
  mains: FakeMainSessions;
  dispose(): Promise<void>;
};

type Parts = Pick<World, "git" | "verify" | "ids" | "mains"> & {
  readonly unitsExitCheck?: PhaseExitCheck;
  readonly knownSecrets?: () => readonly string[];
};

/** The app over `store`; disposing it closes that connection. */
function wire(store: Store, { git, verify, ids, mains, ...opts }: Parts) {
  const bus = new InMemoryEventBus();
  const app = wireApp({
    bus,
    store,
    clock: new ManualClock(new Date(0)),
    ids,
    logger: noopLogger,
    tracer: noopTracer,
    forge: fakeForgeAdapters(),
    git,
    ...verifyFakes(),
    verify,
    skills: { root: "/tmp/livespec-skills-unused", home: "/home/u" },
    mainSessions: mains,
    ...opts,
  });
  return { app, bus };
}

/** A new app on the database of `w` with nothing resolved yet; the caller disposes it. */
export const unstartedApp = (w: World): Scope => wire(openStore<AppDatabase>(w.storePath), w).app;

/** Installs the pack `units`. */
export async function installUnitsPack(app: Scope, options: PackOptions = {}): Promise<void> {
  const files = [
    file("manifest.yaml", unitsManifest(options)),
    file("skills/a/SKILL.md", skillMd("a")),
  ];
  const installed = await app.resolve(PacksToken).install({
    source: { kind: "git", url: "https://example.test/units.git", ref: "main" },
    snapshot: { revision: "r1", files },
  });
  if (!installed.ok) throw new Error(installed.error.code);
}

/** Switches a new project to the pack `units`. */
export async function useUnitsPack(app: Scope, projectId: ProjectId): Promise<void> {
  const projects = app.resolve(ProjectsToken);
  const switched = await projects.changeSettings(projectId, 1, { workflowPack: "units" });
  if (!switched.ok) throw new Error(switched.error.code);
}

export async function setup({
  loops = {},
  modules = [],
  planGate,
  ...opts
}: {
  unitsExitCheck?: PhaseExitCheck;
  knownSecrets?: () => readonly string[];
  planGate?: PackOptions["planGate"];
  loops?: Readonly<Record<string, number>>;
  /** Migration sets besides those the wired app needs. */
  modules?: readonly ModuleMigrations[];
} = {}): Promise<World> {
  const ts = await createTestStore<AppDatabase>({
    modules: [...MODULES, sessionsMigrations, verifyMigrations, ...modules],
  });
  const git = new InMemoryGit();
  git.createRemote(REMOTE, { "README.md": "x" });
  const verify = new SwitchableVerify();
  const ids = new SequentialIdGenerator();
  const mains = new FakeMainSessions();
  const { app, bus } = wire(ts.db, { git, verify, ids, mains, ...opts });
  startRequests(app);
  await startUnits(app);
  await app.resolve(AppSettingsToken).ensure("/home/u");
  await installBundledPacks(app.resolve(PacksToken));
  await installUnitsPack(app, { loops, ...(planGate === undefined ? {} : { planGate }) });
  const projects = app.resolve(ProjectsToken);
  const added = await projects.add({
    repo: { forge: "github", host: "github.com", owner: "acme", name: "api" },
    integrationBranch: "main",
    connection: "conn-1",
    orchestratorModel: { agentId: idOf("agent", "agent-1"), modelId: "m-1" },
  });
  if (!added.ok) throw new Error(added.error.code);
  await useUnitsPack(app, added.value.id);
  const cloned = await git.clone(REMOTE, added.value.clonePath);
  if (!cloned.ok) throw new Error(cloned.error.code);
  return {
    app,
    storePath: ts.path,
    bus,
    git,
    projectId: added.value.id,
    verify,
    ids,
    mains,
    dispose: async () => {
      await app.dispose();
      await ts.dispose();
    },
  };
}

/**
 * Disposes only the app of `w` and wires a new one on the same database, with the same `ids`,
 * `git` and `verify`; `units` runs the units start step.
 */
export async function reopen(w: World, { units }: { units: boolean }): Promise<World> {
  await w.app.dispose();
  const { app, bus } = wire(openStore<AppDatabase>(w.storePath), w);
  startRequests(app);
  if (units) await startUnits(app);
  return {
    ...w,
    app,
    bus,
    dispose: async () => {
      await app.dispose();
      await w.dispose();
    },
  };
}

export type Planned = { w: World; changeId: ChangeId; requirementId: DocId; unitId: UnitId };

/** A change in `build` whose locked plan holds unit `form`, with every lock event published. */
export async function buildWorld(options: Parameters<typeof setup>[0]): Promise<Planned> {
  return formInBuild(await setup(options));
}

/** The classification the plan write of `form` gives. */
type Classified = {
  readonly difficulty?: Difficulty;
  readonly tags?: readonly CapabilityTag[];
  readonly buildMode?: BuildMode;
};

/** Brings a new change of `w` to `build` with the locked plan of unit `form`. */
export async function formInBuild(w: World, classified: Classified = {}): Promise<Planned> {
  const { changeId, requirementId } = await changeInPlan(w);
  await writeForm(w, changeId, requirementId, classified);
  const moved = await w.app.resolve(ChangesToken).nextPhase(changeId, "user");
  if (!moved.ok) throw new Error(moved.error.code);
  const units = w.app.resolve(UnitsToken);
  await until(async () => {
    const { plan } = await units.listUnits(changeId);
    return (
      plan?.lock !== undefined &&
      w.bus.published.some((e) => e.type === "units.changed" && e.payload.version === plan.version)
    );
  }, "plan lock published");
  const unit = (await units.listUnits(changeId)).units[0];
  if (unit === undefined) throw new Error("no unit");
  return { w, changeId, requirementId, unitId: unit.id };
}

/** Starts `form` red and commits in its worktree, so that a finish can use its only round. */
export async function startAndCommit({ w, unitId }: Planned): Promise<void> {
  const started = await w.app.resolve(UnitsToken).start(unitId, {});
  if (!started.ok) throw new Error(started.error.code);
  await commitForm(w, "export const cap = 1;\n");
}

/** Commits `content` in the worktree of `form` with the unit trailer. */
export async function commitForm(w: Pick<World, "app" | "git" | "projectId">, content: string) {
  const dir = unitPath({ ...(await changeRefOf(w)), unit: "form" });
  await w.git.writeFile(dir, "src/form.ts", content);
  const committed = await w.git.commitAll(dir, {
    message: "add the cap",
    trailers: [{ key: "Livespec-Unit", value: "per-ip-cap/form" }],
  });
  if (!committed.ok) throw new Error(committed.error.code);
}

/** A started change in `plan` with one delta requirement and its worktree open. */
export async function changeInPlan(
  w: World,
): Promise<{ changeId: ChangeId; requirementId: DocId }> {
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

export async function writeRequirement(w: World, changeId: ChangeId): Promise<DocId> {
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

/** The repository coordinates of the change `changeInPlan` creates. */
export async function changeRefOf(w: Pick<World, "app" | "projectId">): Promise<ChangeRef> {
  const project = await w.app.resolve(ProjectsToken).get(w.projectId);
  if (!project.ok) throw new Error(project.error.code);
  const clone = project.value.clonePath;
  const root = clone.slice(0, clone.length - "/acme/api".length);
  return { root, owner: "acme", repo: "api", change: "per-ip-cap" };
}

export async function openChangeWorktree(w: World): Promise<void> {
  const opened = await w.app
    .resolve(RepoWorkspaceToken)
    .openChange(await changeRefOf(w), { from: "main" });
  if (!opened.ok) throw new Error(opened.error.code);
}

/** Writes unit `form` and waits for its base run to finish. */
export async function writeForm(
  w: World,
  changeId: ChangeId,
  requirementId: DocId,
  classified: Classified = {},
) {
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
        ...classified,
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
