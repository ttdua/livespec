import { writeFileSync } from "node:fs";
import { join } from "node:path";
import type { Change } from "@livespec/changes";
import { idOf, ok, type ChangeId, type GitAuth, type Result } from "@livespec/contracts";
import {
  InMemoryEventBus,
  ManualClock,
  noopLogger,
  SequentialIdGenerator,
} from "@livespec/contracts/fakes";
import { DEFAULT_PROJECT_SETTINGS, type Project } from "@livespec/projects";
import { changePath, GitCli, RepoWorkspace, SpecsExport } from "@livespec/repo-git";
import { shipRepoOf } from "../../../../apps/web/src/lib/server/composition/ship-repo.ts";
import {
  recordingLogger,
  recordingTracer,
} from "../../../../packages/repo-git/tests/support/recording.ts";
import { gitSync, makeTemp } from "../../../../packages/repo-git/tests/support/temp.ts";

const P = idOf("project", "p-1");
export const CHANGE = "per-ip-cap";
export const BRANCH = `livespec/${CHANGE}`;
export const SPEC = "### Requirement: Per-IP cap\n";

type Failure = { code: string; message: string };
export const must = <T>(r: Result<T, Failure>): T => {
  if (!r.ok) throw new Error(`unexpected ${r.error.code}: ${r.error.message}`);
  return r.value;
};
export const codeOf = (r: Result<unknown, Failure>) => (r.ok ? "ok" : r.error.code);

const changeOf = (id: ChangeId): Change => ({
  id,
  projectId: P,
  name: CHANGE,
  createdAt: new Date(0),
  priority: "normal",
  dependsOn: [],
  context: { summary: "Cap requests per IP", references: [], notes: [] },
  state: {
    stage: "started",
    pin: { packId: "pk", versionId: "v-1", number: 1 },
    phase: { phaseId: "ship-1", kind: "ship", iteration: 1 },
    paused: false,
    mainSessionOpened: false,
    startedAt: new Date(0),
    changeIterations: 0,
    leftPlan: true,
    phaseIterations: {},
  },
  version: 1,
});

const projectAt = (clonePath: string, repo: string): Project => ({
  id: P,
  repo: { forge: "gitea", host: "127.0.0.1", owner: "acme", name: repo },
  integrationBranch: "main",
  clonePath,
  createdAt: new Date(0),
  settings: {
    version: 1,
    value: {
      ...DEFAULT_PROJECT_SETTINGS,
      connection: "gitea:127.0.0.1:alice",
      orchestratorModel: { agentId: idOf("agent", "a"), modelId: "m" },
    },
  },
});

/** The shipping port on the system git: a clone of `url` with the worktree of change `changeId`. */
export async function openRealGit(o: {
  root: string;
  name: string;
  url: string;
  auth: GitAuth;
  env: Record<string, string>;
  changeId: ChangeId;
}) {
  const { root, name, url, auth, env, changeId } = o;
  const logger = recordingLogger();
  const tracer = recordingTracer();
  const git = new GitCli({ logger: noopLogger, env });
  const workspace = new RepoWorkspace({ git, logger, tracer, schemes: ["http:"] });
  const ref = { root, owner: "acme", repo: name, change: CHANGE };
  const clone = must(await workspace.openProject(ref, { url, auth })).path;
  must(await workspace.openChange(ref, { from: "main" }));
  const state = { token: auth.token };
  const repo = shipRepoOf({
    changes: { get: async (id) => (id === changeId ? changeOf(id) : undefined) },
    projects: { findById: async () => projectAt(clone, name) },
    unitNames: async () => ["form"],
    credentials: async () => ok({ username: auth.username, token: state.token }),
    workspace,
    specsExport: new SpecsExport({
      source: { render: async () => [{ path: "specs/rate-limit/spec.md", content: SPEC }] },
      workspace,
      bus: new InMemoryEventBus(),
      ids: new SequentialIdGenerator(),
      clock: new ManualClock(new Date(0)),
      logger,
      tracer,
    }),
    git,
  });
  const run = (dir: string, ...args: string[]) => gitSync(dir, env, ...args).trim();
  const commit = (dir: string, file: string) => {
    writeFileSync(join(dir, file), `${file}\n`);
    run(dir, "add", "-A");
    run(dir, "commit", "-m", `add ${file}`);
    return run(dir, "rev-parse", "HEAD");
  };
  return {
    repo,
    workspace,
    ref,
    clone,
    state,
    run,
    commit,
    dir: changePath(ref),
    recorded: () => JSON.stringify([logger.entries, tracer.spans]),
  };
}

export type MergeKind = "squash" | "rebase";

/** Merges `head` into `main` of the bare repository `remoteDir` as a forge does; the new commit. */
export function mergeInto(
  remoteDir: string,
  env: Record<string, string>,
  kind: MergeKind,
  head: string,
): string {
  const dir = makeTemp("forge-merge-");
  const run = (...args: string[]) => gitSync(dir, env, ...args).trim();
  run("clone", "-q", remoteDir, ".");
  if (kind === "squash") {
    run("merge", "-q", "--squash", head);
    run("commit", "-q", "-m", "squashed");
  } else run("cherry-pick", `HEAD..${head}`);
  run("push", "-q", "origin", "HEAD:main");
  return run("rev-parse", "HEAD");
}
