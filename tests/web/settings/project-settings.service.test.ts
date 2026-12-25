import { expect, test } from "bun:test";
import { domainError, err, idOf, ok, type AgentId } from "@livespec/contracts";
import type { Holder } from "@livespec/projects";
import {
  projectSettingsView,
  type ProjectSettingsSources,
} from "../../../apps/web/src/lib/features/settings/server/project-settings.service.ts";

function sources(rows: number, holders: readonly Holder[] = []) {
  const calls: string[] = [];
  const names = Array.from({ length: rows }, (_, i) => `skill-${i}`);
  const agents = [idOf("agent", "pi"), idOf("agent", "other")];
  const s: ProjectSettingsSources = {
    projects: {
      get: async () => {
        calls.push("get");
        return ok({
          repo: { owner: "acme", name: "demo" },
          clonePath: "/home/u/ls_projects/acme/demo",
          settings: {
            version: 3,
            value: {
              workflowPack: "agent-skills",
              mode: "premium",
              frontier: true,
              writableFolders: ["gen"],
            },
          },
        } as never);
      },
    },
    packs: {
      list: async () => {
        calls.push("list");
        return { packs: [], holders };
      },
    },
    skills: {
      listSkills: async () => {
        calls.push("listSkills");
        return names.map(
          (name) =>
            ({
              name,
              description: "",
              kind: "shared",
              sourceId: 1,
              latestVersion: 1,
              orphaned: false,
            }) as const,
        );
      },
      projectSkills: async () => {
        calls.push("projectSkills");
        return names.map((name) => ({ name, enabled: true, roles: null, phaseKinds: null }));
      },
    },
    mcp: {
      listServers: async () => {
        calls.push("listServers");
        return names.map((name) => ({
          name,
          transport: { kind: "stdio" as const, command: "/x", args: [] },
          variables: [],
          check: null,
          optIn: null,
        }));
      },
      runtimeTools: async () => {
        calls.push("runtimeTools");
        return {
          reportedAt: null,
          servers: names.map((name) => ({ name, tools: [], flagged: false, deniedFor: null })),
          tools: names.map((name) => ({ name, deniedFor: null })),
          unmatched: [],
        };
      },
    },
    pools: {
      listAgents: async () => {
        calls.push("listAgents");
        return agents.map((id: AgentId) => ({ id })) as never;
      },
    },
    specInit: {
      state: async () => {
        calls.push("state");
        return { available: false, reason: "no" };
      },
    },
  };
  return { s, calls };
}

const id = "p1";

test("call counts are equal for 1 and 20 rows with 2 agents", async () => {
  const one = sources(1);
  const twenty = sources(20);
  expect((await projectSettingsView(one.s, id)).ok).toBe(true);
  const view = await projectSettingsView(twenty.s, id);
  expect(one.calls.toSorted()).toEqual(twenty.calls.toSorted());
  expect(one.calls.filter((c) => c === "runtimeTools")).toHaveLength(2);
  expect(one.calls.toSorted()).toEqual(
    [
      "get",
      "list",
      "listAgents",
      "listServers",
      "listSkills",
      "projectSkills",
      "runtimeTools",
      "runtimeTools",
      "state",
    ].toSorted(),
  );
  expect(view.ok && view.value.skills).toHaveLength(20);
  expect(view.ok && view.value.project).toEqual({
    id,
    name: "acme/demo",
    settingsVersion: 3,
    workflowPack: "agent-skills",
    writableFolders: ["gen"],
    clonePath: "/home/u/ls_projects/acme/demo",
    mode: "premium",
    frontier: true,
  });
});

test("unknown or malformed project gives project-not-found", async () => {
  const { s } = sources(1);
  const missing = await projectSettingsView(
    { ...s, projects: { get: async () => err(domainError("project-not-found", "x")) } },
    id,
  );
  expect(missing.ok === false && missing.error.code).toBe("project-not-found");
  const malformed = await projectSettingsView(s, "");
  expect(malformed.ok === false && malformed.error.code).toBe("project-not-found");
});

test("holders pass through from the pack list", async () => {
  const holders: Holder[] = [{ kind: "change", id: "c1", title: "Rate limit" }];
  const view = await projectSettingsView(sources(1, holders).s, id);
  expect(view.ok && view.value.packs.holders).toEqual(holders);
});
