import { afterAll, beforeAll, expect, test } from "bun:test";
import { existsSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { idOf, ok } from "@livespec/contracts";
import {
  InMemoryEventBus,
  ManualClock,
  SequentialIdGenerator,
  noopTracer,
  noopLogger,
} from "@livespec/contracts/fakes";
import type { Connection } from "@livespec/forge";
import { recordingLogger } from "@livespec/forge/testing";
import type { Project } from "@livespec/projects";
import { GitCli, RepoWorkspace } from "@livespec/repo-git";
import { createCloneJobStore } from "../../../apps/web/src/lib/features/projects/server/clone-job-store.ts";
import { runCloneJob } from "../../../apps/web/src/lib/features/projects/server/run-clone-job.ts";
import {
  type GitServer,
  startGitServer,
} from "../../../packages/repo-git/tests/support/http-git-server.ts";
import {
  cleanupTemp,
  gitSync,
  isolatedGitEnv,
  makeTemp,
} from "../../../packages/repo-git/tests/support/temp.ts";

const USER = "alice";
const TOKEN = "tok-123";

let server: GitServer;
let temp: string;

beforeAll(async () => {
  temp = makeTemp("clone-http-");
  mkdirSync(join(temp, "home"));
  server = await startGitServer({ root: join(temp, "srv"), username: USER, token: TOKEN });
  await server.seed("acme/app", { "README.md": "# app\n" });
});

afterAll(async () => {
  await server.stop();
  cleanupTemp();
});

test("Token stays on the server", async () => {
  const base = `http://127.0.0.1:${new URL(server.url("acme/app")).port}`;
  const connection: Connection = {
    ref: `gitea:127.0.0.1:${new URL(base).port}:work`,
    forge: "gitea",
    host: new URL(base).host,
    user: USER,
    teaLogin: "work",
    baseUrl: base,
    connectedAt: new Date(0),
  };
  const root = join(temp, "projects");
  const project: Project = {
    id: idOf("project", "p1"),
    repo: { forge: "gitea", host: connection.host, owner: "acme", name: "app" },
    integrationBranch: "main",
    clonePath: `${root}/acme/app`,
    createdAt: new Date(0),
    settings: {
      version: 1,
      value: {
        connection: connection.ref,
        orchestratorModel: { agentId: idOf("agent", "pi-ai"), modelId: "m" },
        mode: "standard",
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
  const bus = new InMemoryEventBus();
  const { logger, records } = recordingLogger();
  const env = isolatedGitEnv(join(temp, "home"));
  const workspace = new RepoWorkspace({
    git: new GitCli({ logger: noopLogger, env }),
    schemes: ["http:"],
    bus,
    clock: new ManualClock(new Date(0)),
    ids: new SequentialIdGenerator(),
    logger,
    tracer: noopTracer,
  });
  const store = createCloneJobStore();
  await runCloneJob(
    {
      tokens: { token: async () => ok(TOKEN), fresh: async () => ok(TOKEN), clear: () => {} },
      workspace,
      projects: { discard: async () => ok(project) },
      store,
      logger,
    },
    project,
    connection,
  );
  expect(store.state(project.id)).toEqual({ outcome: "succeeded" });
  expect(existsSync(join(root, "acme/app/README.md"))).toBe(true);
  const origin = gitSync(join(root, "acme/app"), env, "config", "remote.origin.url").trim();
  expect(origin).toBe(server.url("acme/app"));
  expect(JSON.stringify(records)).not.toContain(TOKEN);
  expect(JSON.stringify(bus.published)).not.toContain(TOKEN);
  expect(origin).not.toContain(TOKEN);
});
