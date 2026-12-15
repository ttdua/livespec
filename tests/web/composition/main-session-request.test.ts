import { describe, expect, test } from "bun:test";
import type { Change } from "@livespec/changes";
import { domainError, err, idOf, ok } from "@livespec/contracts";
import { noopLogger } from "@livespec/contracts/fakes";
import { workBrief } from "@livespec/decider";
import { DEFAULT_PROJECT_SETTINGS, type Project } from "@livespec/projects";
import { mainSessionRequest } from "../../../apps/web/src/lib/server/composition/main-session-request.ts";

const PROJECT = idOf("project", "p1");
const CHANGE = idOf("change", "c1");

const project: Project = {
  id: PROJECT,
  repo: { forge: "github", host: "github.com", owner: "acme", name: "api" },
  integrationBranch: "trunk",
  clonePath: "/home/u/ls_projects/acme/api",
  createdAt: new Date(0),
  settings: {
    version: 1,
    value: {
      ...DEFAULT_PROJECT_SETTINGS,
      connection: "conn-1",
      orchestratorModel: { agentId: idOf("agent", "a"), modelId: "m" },
    },
  },
};

const change: Change = {
  id: CHANGE,
  projectId: PROJECT,
  name: "per-ip-cap",
  createdAt: new Date(0),
  priority: "high",
  dependsOn: [],
  context: { summary: "s", references: [], notes: [] },
  state: {
    stage: "started",
    pin: { packId: "agent-skills", versionId: "v2", number: 2 },
    phase: { phaseId: "define", kind: "specify", iteration: 1 },
    paused: false,
    sessionGeneration: 1,
    startedAt: new Date(0),
    changeIterations: 0,
    leftPlan: false,
    phaseIterations: {},
  },
  version: 1,
};

type OpenCall = { ref: unknown; opts: unknown };

function setup(
  o: {
    change?: Change | undefined;
    project?: Project | undefined;
    openFails?: boolean;
  } = {},
) {
  const opened: OpenCall[] = [];
  const found = "change" in o ? o.change : change;
  const owner = "project" in o ? o.project : project;
  const request = mainSessionRequest({
    changes: {
      get: async (id) => (found !== undefined && found.id === id ? found : undefined),
    },
    projects: {
      get: async (id) =>
        owner !== undefined && owner.id === id
          ? ok(owner)
          : err(domainError("project-not-found", "no project")),
    },
    workspace: {
      openChange: async (ref, opts) => {
        opened.push({ ref, opts });
        if (o.openFails === true) return err(domainError("not-found", "clone missing"));
        return ok({
          path: "/home/u/ls_projects/acme/api/.worktrees/per-ip-cap",
          branch: "x",
          head: "h",
        });
      },
    },
    logger: noopLogger,
  });
  return { request, opened };
}

const ask = { projectId: PROJECT, changeId: CHANGE, generation: 2 };

describe("mainSessionRequest", () => {
  test("a started change gets a main request in its worktree", async () => {
    const { request, opened } = setup();
    expect(await request(ask)).toEqual({
      projectId: PROJECT,
      subject: { kind: "change", id: CHANGE },
      role: "main",
      cwd: "/home/u/ls_projects/acme/api/.worktrees/per-ip-cap",
      work: { kind: "main", phase: "specify", areas: [], ui: false },
      phaseKind: "specify",
      generation: 2,
      taskId: `change:${CHANGE}`,
      priority: "high",
      pack: { versionId: "v2", phaseId: "define" },
      brief: workBrief({ kind: "change-main", name: change.name, ...change.context }),
    });
    expect(opened).toEqual([
      {
        ref: { root: "/home/u/ls_projects", owner: "acme", repo: "api", change: "per-ip-cap" },
        opts: { from: "trunk" },
      },
    ]);
  });

  test("Main session carries the change brief", async () => {
    const briefed: Change = {
      ...change,
      context: { summary: "Add login", references: ["#12"], notes: ["Mind the cache"] },
    };
    const { request } = setup({ change: briefed });
    expect((await request(ask))?.brief).toEqual(
      workBrief({
        kind: "change-main",
        name: "per-ip-cap",
        summary: "Add login",
        references: ["#12"],
        notes: ["Mind the cache"],
      }),
    );
  });

  test("change not found gives no request", async () => {
    const { request, opened } = setup({ change: undefined });
    expect(await request(ask)).toBeUndefined();
    expect(opened).toEqual([]);
  });

  test("project not found gives no request", async () => {
    const { request, opened } = setup({ project: undefined });
    expect(await request(ask)).toBeUndefined();
    expect(opened).toEqual([]);
  });

  test("an openChange error gives no request", async () => {
    const { request } = setup({ openFails: true });
    expect(await request(ask)).toBeUndefined();
  });

  test("a change not started gives no request", async () => {
    const { request } = setup({ change: { ...change, state: { stage: "not-started" } } });
    expect(await request(ask)).toBeUndefined();
  });
});
