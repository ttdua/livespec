import { describe, expect, test } from "bun:test";
import {
  InMemoryEventBus,
  InMemoryGit,
  ManualClock,
  SequentialIdGenerator,
  noopLogger,
  noopTracer,
} from "@livespec/contracts/fakes";
import { ok } from "@livespec/contracts";
import { InMemoryForge } from "@livespec/contracts/fakes";
import { forgeMigrations, type Connection } from "@livespec/forge";
import { fakeForgeAdapters } from "@livespec/forge/testing";
import { projectsMigrations } from "@livespec/projects";
import { createTestStore } from "@livespec/store/testing";
import { dialogsMigrations } from "../../../apps/web/src/lib/features/dialogs/server/drafts.store.ts";
import {
  AppSettingsToken,
  CloneJobsToken,
  ConnectionsViewToken,
  EnvironmentProbeToken,
  ProjectsToken,
  RepositorySearchToken,
  type AppDatabase,
} from "../../../apps/web/src/lib/server/composition/tokens.ts";
import { wireApp } from "../../../apps/web/src/lib/server/composition/wire.ts";
import { verifyFakes } from "./verify-fakes.ts";

const URL_ = "https://github.com/acme/api.git";
const connection: Connection = {
  ref: "github:github.com:octo",
  forge: "github",
  host: "github.com",
  user: "octo",
  connectedAt: new Date(0),
};

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

describe("clone wiring", () => {
  test("Clone publishes progress", async () => {
    await using ts = await createTestStore<AppDatabase>({
      modules: [forgeMigrations, projectsMigrations, dialogsMigrations],
    });
    const clock = new ManualClock(new Date(0));
    const git = new InMemoryGit();
    git.createRemote(URL_, { "a.txt": "a" }, { username: "octo", token: "tok-123" });
    git.scriptCloneProgress(URL_, [20, 60]);
    const forge = fakeForgeAdapters();
    forge.gh.setToken("github.com", "octo", "tok-123");
    const bus = new InMemoryEventBus();
    const fixtureForge = new InMemoryForge({ marker: "m", clock });
    fixtureForge.addRepository({
      repo: { host: "github.com", owner: "acme", name: "api" },
      defaultBranch: "main",
      private: false,
    });
    const app = wireApp({
      store: ts.db,
      clock,
      ids: new SequentialIdGenerator(),
      bus,
      logger: noopLogger,
      tracer: noopTracer,
      forge,
      forgeFactories: {
        github: { forConnection: () => ok(fixtureForge) },
        gitea: { forConnection: () => ok(fixtureForge) },
      },
      git,
      ...verifyFakes(),
      skills: { root: "/tmp/livespec-skills-unused", home: "/home/u" },
    });
    await app.resolve(AppSettingsToken).ensure("/home/u");
    const added = await app.resolve(ProjectsToken).add({
      repo: { forge: "github", host: "github.com", owner: "acme", name: "api" },
      integrationBranch: "main",
      connection: connection.ref,
      orchestratorModel: { agentId: "agent-1", modelId: "m-1" },
    });
    if (!added.ok) throw new Error("add failed");
    const project = added.value;
    const jobs = app.resolve(CloneJobsToken);
    jobs.start(project, connection);
    await wait(30);
    expect(jobs.state(project.id)).toEqual({ outcome: "succeeded" });
    const clone = bus.published.filter(
      (e) => e.type === "project.clone-progress" || e.type === "project.clone-finished",
    );
    expect(clone.length).toBeGreaterThan(1);
    for (const e of clone) {
      expect("projectId" in e && e.projectId).toBe(project.id);
    }
    expect(clone.at(-1)?.type).toBe("project.clone-finished");
    expect((await git.status(project.clonePath)).ok).toBe(true);
    app.resolve(EnvironmentProbeToken);
    app.resolve(ConnectionsViewToken);
    const found = await app.resolve(RepositorySearchToken).find(connection.ref, {
      owner: "acme",
      name: "api",
    });
    // The connection is not stored here, so the search reports it unknown.
    expect(!found.ok && found.error.code).toBe("not-found");
    await app.dispose();
  });
});
