import { describe, expect, test } from "bun:test";
import { domainError, err, idOf, ok } from "@livespec/contracts";
import { noopLogger } from "@livespec/contracts/fakes";
import { DEFAULT_PROJECT_SETTINGS, type Project } from "@livespec/projects";
import {
  appIndependenceOf,
  projectSettingsOf,
} from "../../../apps/web/src/lib/server/composition/wire-sessions.ts";

const PROJECT = idOf("project", "p1");

const projectWith = (over: Partial<typeof DEFAULT_PROJECT_SETTINGS>): Project => ({
  id: PROJECT,
  repo: { forge: "github", host: "github.com", owner: "acme", name: "api" },
  integrationBranch: "main",
  clonePath: "/home/u/ls_projects/acme/api",
  createdAt: new Date(0),
  settings: {
    version: 1,
    value: {
      ...DEFAULT_PROJECT_SETTINGS,
      connection: "conn-1",
      orchestratorModel: { agentId: idOf("agent", "a"), modelId: "m" },
      ...over,
    },
  },
});

describe("session pool project settings adapter", () => {
  test("a project stored with emptyTier down reads allowTierDown as true", async () => {
    const settings = projectSettingsOf(
      {
        get: async () => ok(projectWith({ emptyTier: "down", frontier: true, mode: "premium" })),
      },
      noopLogger,
    );
    expect(await settings(PROJECT)).toEqual({
      mode: "premium",
      frontier: true,
      allowTierDown: true,
    });
  });

  test("a failed project lookup yields the defaults with allowTierDown false", async () => {
    const settings = projectSettingsOf(
      { get: async () => err(domainError("project-not-found", "missing")) },
      noopLogger,
    );
    expect(await settings(PROJECT)).toEqual({
      mode: "standard",
      frontier: false,
      allowTierDown: false,
    });
  });
});

describe("session pool app settings adapter", () => {
  test("appIndependenceOf returns the stored value", async () => {
    const stored = (value: boolean) =>
      appIndependenceOf({
        get: async () => ({
          version: 1,
          value: {
            projectsRoot: "/home/u/ls_projects",
            limits: { totalSessions: 4, shapingSessions: 2 },
            reviewerIndependence: value,
            outboxRetentionDays: 30,
          },
        }),
      });
    expect(await stored(true).reviewerIndependence()).toBe(true);
    expect(await stored(false).reviewerIndependence()).toBe(false);
  });
});
