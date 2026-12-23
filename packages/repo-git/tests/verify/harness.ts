import { type GitAuth, type Result, idOf } from "@livespec/contracts";
import {
  InMemoryEventBus,
  InMemoryGit,
  ManualClock,
  ScriptedVerify,
  SequentialIdGenerator,
} from "@livespec/contracts/fakes";
import { createTestStore, type TestStore } from "@livespec/store/testing";
import type { KyselyPlugin } from "kysely";
import { recordingLogger, recordingTracer } from "../support/recording.ts";
import type { RepoRef } from "../../src/workspace/refs.ts";
import { RepoWorkspace } from "../../src/workspace/repo-workspace.ts";
import { RecordingDependencyLinker } from "../../src/verify/dependency-links.ts";
import { verifyMigrations } from "../../src/verify/migrations.ts";
import { createVerifyRunner } from "../../src/verify/runner.ts";
import { FakeSignals } from "./test-support.ts";
import type {
  VerifyDb,
  VerifyRunnerDeps,
  VerifyRunRequest,
  VerifyTarget,
} from "../../src/verify/types.ts";
import type { VerifyPort } from "@livespec/contracts";

export const URL_ = "https://h/acme/app";
export const AUTH: GitAuth = { username: "u", token: "tok" };
export const REF: RepoRef = { root: "/p", owner: "acme", repo: "app" };
export const CLONE = "/p/acme/app";
export const CHANGE_DIR = `${CLONE}/.worktrees/add-login`;
export const UNIT_DIR = `${CLONE}/.worktrees/add-login--form`;
export const CHANGE = { ...REF, change: "add-login" };
export const UNIT = { ...CHANGE, unit: "form" };

export function must<T, E extends { code: string; message: string }>(r: Result<T, E>): T {
  if (!r.ok) throw new Error(`expected ok, got ${r.error.code}: ${r.error.message}`);
  return r.value;
}

export const target = {
  change: (): VerifyTarget => ({ kind: "change", ref: CHANGE }),
  unit: (): VerifyTarget => ({ kind: "unit", ref: UNIT }),
  base: (base = "main", unit?: string): VerifyTarget => ({
    kind: "base",
    ref: CHANGE,
    base,
    ...(unit === undefined ? {} : { unit }),
  }),
};

export function request(over: Partial<VerifyRunRequest> = {}): VerifyRunRequest {
  return {
    projectId: idOf("project", "p1"),
    changeId: idOf("change", "c1"),
    target: target.change(),
    command: "bun test",
    timeoutMs: 5000,
    ...over,
  };
}

export type HarnessOptions = {
  /** Replaces the port the runner uses (the scripted one stays reachable as `scripted`). */
  readonly port?: (scripted: ScriptedVerify) => VerifyPort;
  /** Wraps the workspace given to the runner. */
  readonly wrap?: (ws: RepoWorkspace, scripted: ScriptedVerify) => VerifyRunnerDeps["workspace"];
  readonly plugin?: KyselyPlugin;
  readonly withChangeDir?: boolean;
  readonly stopTimeoutMs?: number;
  readonly knownSecrets?: () => readonly string[];
};

export async function createHarness(options: HarnessOptions = {}) {
  const git = new InMemoryGit();
  git.createRemote(URL_, { "README.md": "x" }, AUTH);
  const logger = recordingLogger();
  const tracer = recordingTracer();
  const ws = new RepoWorkspace({ git, logger, tracer, schemes: ["https:"] });
  must(await ws.openProject(REF, { url: URL_, auth: AUTH }));
  must(await ws.openChange(CHANGE, { from: "main" }));
  must(await ws.openUnit(UNIT));
  const scripted = new ScriptedVerify();
  if (options.withChangeDir !== false) {
    scripted.addDirectory(CHANGE_DIR);
    scripted.addDirectory(UNIT_DIR);
  }
  const workspace: VerifyRunnerDeps["workspace"] = options.wrap?.(ws, scripted) ?? {
    resolveCommit: (ref, rev) => ws.resolveCommit(ref, rev),
    removeVerifyBase: (ref, o) => ws.removeVerifyBase(ref, o),
    async openVerifyBase(ref, o) {
      const opened = await ws.openVerifyBase(ref, o);
      if (opened.ok) scripted.addDirectory(opened.value.path);
      return opened;
    },
  };
  const store: TestStore<VerifyDb> = await createTestStore<VerifyDb>({
    modules: [verifyMigrations],
  });
  const bus = new InMemoryEventBus();
  const clock = new ManualClock(new Date(1_000_000));
  const linker = new RecordingDependencyLinker();
  const signals = new FakeSignals();
  const timers: { fn: () => void; cancelled: boolean }[] = [];
  const deps: VerifyRunnerDeps = {
    db: options.plugin === undefined ? store.db : store.db.withPlugin(options.plugin),
    workspace,
    verify: options.port?.(scripted) ?? scripted,
    linker,
    bus,
    clock,
    ids: new SequentialIdGenerator(),
    signals,
    knownSecrets: options.knownSecrets ?? (() => ["ghp_known"]),
    logger,
    tracer,
    ...(options.stopTimeoutMs === undefined ? {} : { stopTimeoutMs: options.stopTimeoutMs }),
    schedule: (fn) => {
      const t = { fn, cancelled: false };
      timers.push(t);
      return () => {
        t.cancelled = true;
      };
    },
  };
  const runner = createVerifyRunner(deps);
  return {
    git,
    ws,
    scripted,
    store,
    db: store.db,
    bus,
    clock,
    linker,
    signals,
    logger,
    tracer,
    deps,
    runner,
    fireTimers: () => {
      for (const t of timers.splice(0)) if (!t.cancelled) t.fn();
    },
    types: () => bus.published.map((e) => e.type),
    worktrees: async () => must(await git.listWorktrees(CLONE)),
    dispose: () => store.dispose(),
  };
}

export type Harness = Awaited<ReturnType<typeof createHarness>>;
