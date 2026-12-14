import { describe, expect, test } from "bun:test";
import type { Change } from "@livespec/changes";
import { idOf, type ProjectId } from "@livespec/contracts";
import { noopLogger } from "@livespec/contracts/fakes";
import { workBrief } from "@livespec/decider";
import type { Project } from "@livespec/projects";
import { mainSessionRequest } from "./main-session-request.ts";

const PROJECT_ID = idOf("project", "p1") as ProjectId;
const PIN = { packId: "agent-skills", versionId: "v2", number: 2 };

const change: Change = {
  id: idOf("change", "c1"),
  projectId: PROJECT_ID,
  name: "add-login",
  createdAt: new Date(0),
  priority: "normal",
  dependsOn: [],
  context: { summary: "Add login", references: ["#12"], notes: ["Mind the cache"] },
  state: {
    stage: "started",
    pin: PIN,
    phase: { phaseId: "build", kind: "build", iteration: 1 },
    paused: false,
    sessionGeneration: 0,
    startedAt: new Date(0),
    changeIterations: 3,
    leftPlan: false,
    phaseIterations: {},
  },
  version: 1,
};

const project: Project = {
  id: PROJECT_ID,
  repo: { host: "github.com", owner: "acme", name: "api", forge: "github" },
  integrationBranch: "main",
  clonePath: "/root/acme/api",
  createdAt: new Date(0),
  settings: {
    version: 1,
    value: {
      connection: "local",
      orchestratorModel: { agentId: idOf("agent", "pi"), modelId: "m" },
      mode: "standard",
      frontier: false,
      allowTierDown: false,
      planGate: "on-escalation",
      dependencyBlock: "build",
      specConcurrency: "lock",
      workflowPack: "agent-skills",
    },
  },
};

describe("mainSessionRequest", () => {
  test("Main session carries the change brief", async () => {
    const request = mainSessionRequest({
      changes: { get: async () => change },
      projects: { get: async () => ({ ok: true, value: project }) },
      workspace: {
        openChange: async () => ({
          ok: true,
          value: { path: "/root/acme/api/add-login", branch: "add-login", head: "abc" },
        }),
      },
      logger: noopLogger,
    });

    const opened = await request({
      projectId: PROJECT_ID,
      changeId: change.id,
      generation: 0,
    });

    expect(opened?.brief).toEqual(
      workBrief({
        kind: "change-main",
        name: "add-login",
        summary: "Add login",
        references: ["#12"],
        notes: ["Mind the cache"],
      }),
    );
  });
});
