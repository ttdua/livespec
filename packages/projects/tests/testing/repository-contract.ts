import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { idOf } from "@livespec/contracts";
import type { RepositoryFactory } from "../../src/server/ports.ts";
import type {
  AppSettings,
  HistoryEntry,
  Project,
  ProjectSettings,
  Versioned,
} from "../../src/domain/values.ts";

type Repos = ReturnType<RepositoryFactory>;
type Setup = () => Promise<{ repos: Repos; dispose: () => Promise<void> }>;

export const SETTINGS: ProjectSettings = {
  connection: "main",
  orchestratorModel: { agentId: idOf("agent", "claude"), modelId: "opus" },
  mode: "budget",
  frontier: true,
  allowTierDown: true,
  planGate: "on-escalation",
  dependencyBlock: "build",
  specConcurrency: "detect",
  workflowPack: "superpowers",
  writableFolders: ["node_modules/.cache"],
};

export function projectOf(
  id: string,
  name: string,
  createdAt: number,
  settings: ProjectSettings = SETTINGS,
): Project {
  return {
    id: idOf("project", id),
    repo: { forge: "github", host: "github.com", owner: "acme", name },
    integrationBranch: "main",
    clonePath: `/data/acme/${name}`,
    createdAt: new Date(createdAt),
    settings: { version: 1, value: settings },
  };
}

export function historyOf<T>(
  version: number,
  settings: T,
  changed: readonly string[] = [],
): HistoryEntry<T> {
  return { version, settings, changed, changedAt: new Date(1000 + version) };
}

export const APP: AppSettings = {
  projectsRoot: "/data",
  limits: { totalSessions: 8, shapingSessions: 2 },
  reviewerIndependence: false,
  outboxRetentionDays: 30,
};

export function describeRepositoryContract(label: string, setup: Setup): void {
  describe(`repository contract: ${label}`, () => {
    let repos: Repos;
    let dispose: () => Promise<void>;
    beforeEach(async () => {
      ({ repos, dispose } = await setup());
    });
    afterEach(async () => {
      await dispose();
    });

    test("insert then findById returns an equal project", async () => {
      const project = projectOf("p1", "api", 1000);
      expect((await repos.projects.insert(project, historyOf(1, SETTINGS))).ok).toBe(true);
      expect(await repos.projects.findById(project.id)).toEqual(project);
    });

    test("unknown id finds nothing", async () => {
      expect(await repos.projects.findById(idOf("project", "nope"))).toBeUndefined();
    });

    test("same host/owner/name under another id is project-exists", async () => {
      await repos.projects.insert(projectOf("p1", "api", 1000), historyOf(1, SETTINGS));
      const second = await repos.projects.insert(
        projectOf("p2", "api", 2000),
        historyOf(1, SETTINGS),
      );
      expect(second.ok).toBe(false);
      if (!second.ok) expect(second.error.code).toBe("project-exists");
    });

    test("duplicate id rejects even with the same repository", async () => {
      const project = projectOf("p1", "api", 1000);
      await repos.projects.insert(project, historyOf(1, SETTINGS));
      await expect(repos.projects.insert(project, historyOf(1, SETTINGS))).rejects.toThrow();
    });

    test("saveSettings succeeds once for a version, then conflicts", async () => {
      const project = projectOf("p1", "api", 1000);
      await repos.projects.insert(project, historyOf(1, SETTINGS));
      const v2: ProjectSettings = { ...SETTINGS, frontier: false };
      const v3: ProjectSettings = { ...SETTINGS, mode: "standard" };
      const first = await repos.projects.saveSettings(
        project.id,
        1,
        { version: 2, value: v2 },
        historyOf(2, v2, ["settings.frontier"]),
      );
      expect(first.ok).toBe(true);
      const stale = await repos.projects.saveSettings(
        project.id,
        1,
        { version: 2, value: v3 },
        historyOf(2, v3, ["settings.mode"]),
      );
      expect(stale.ok).toBe(false);
      if (!stale.ok) expect(stale.error.code).toBe("settings-conflict");
      expect((await repos.projects.findById(project.id))?.settings).toEqual({
        version: 2,
        value: v2,
      });
    });

    test("history is newest first", async () => {
      const project = projectOf("p1", "api", 1000);
      await repos.projects.insert(project, historyOf(1, SETTINGS));
      for (const version of [2, 3]) {
        const value: ProjectSettings = { ...SETTINGS, workflowPack: `pack-${version}` };
        await repos.projects.saveSettings(
          project.id,
          version - 1,
          { version, value },
          historyOf(version, value, ["settings.workflowPack"]),
        );
      }
      const history = await repos.projects.history(project.id);
      expect(history.map((h) => h.version)).toEqual([3, 2, 1]);
      expect(history[0]?.changed).toEqual(["settings.workflowPack"]);
      expect(history[2]?.changed).toEqual([]);
      expect(history[2]?.changedAt).toEqual(new Date(1001));
    });

    test("list is empty, then ordered by creation time", async () => {
      expect(await repos.projects.list()).toEqual([]);
      const late = projectOf("a", "late", 3000);
      const early = projectOf("z", "early", 1000);
      await repos.projects.insert(late, historyOf(1, SETTINGS));
      await repos.projects.insert(early, historyOf(1, SETTINGS));
      expect((await repos.projects.list()).map((p) => p.id)).toEqual([early.id, late.id]);
    });

    test("list breaks creation-time ties by id", async () => {
      await repos.projects.insert(projectOf("b", "two", 1000), historyOf(1, SETTINGS));
      await repos.projects.insert(projectOf("a", "one", 1000), historyOf(1, SETTINGS));
      expect((await repos.projects.list()).map((p) => p.id)).toEqual([
        idOf("project", "a"),
        idOf("project", "b"),
      ]);
    });

    test("remove deletes the project and its history", async () => {
      const project = projectOf("p1", "api", 1000);
      await repos.projects.insert(project, historyOf(1, SETTINGS));
      const v2: ProjectSettings = { ...SETTINGS, frontier: false };
      await repos.projects.saveSettings(
        project.id,
        1,
        { version: 2, value: v2 },
        historyOf(2, v2, ["settings.frontier"]),
      );
      expect(await repos.projects.remove(project.id)).toBe(true);
      expect(await repos.projects.findById(project.id)).toBeUndefined();
      expect(await repos.projects.history(project.id)).toEqual([]);
      expect(await repos.projects.remove(project.id)).toBe(false);
    });

    test("app insertInitial succeeds once and keeps the first value", async () => {
      const first: Versioned<AppSettings> = { version: 1, value: APP };
      const other: AppSettings = { ...APP, projectsRoot: "/other" };
      expect(await repos.appSettings.get()).toBeUndefined();
      expect(await repos.appSettings.insertInitial(first, historyOf(1, APP))).toBe(true);
      expect(
        await repos.appSettings.insertInitial({ version: 1, value: other }, historyOf(1, other)),
      ).toBe(false);
      expect(await repos.appSettings.get()).toEqual(first);
      expect(await repos.appSettings.history()).toHaveLength(1);
    });

    test("app save with a stale version conflicts", async () => {
      await repos.appSettings.insertInitial({ version: 1, value: APP }, historyOf(1, APP));
      const v2: AppSettings = { ...APP, projectsRoot: "/v2" };
      const v3: AppSettings = { ...APP, projectsRoot: "/v3" };
      const ok = await repos.appSettings.save(
        1,
        { version: 2, value: v2 },
        historyOf(2, v2, ["settings.projectsRoot"]),
      );
      expect(ok.ok).toBe(true);
      const stale = await repos.appSettings.save(
        1,
        { version: 2, value: v3 },
        historyOf(2, v3, ["settings.projectsRoot"]),
      );
      expect(stale.ok).toBe(false);
      if (!stale.ok) expect(stale.error.code).toBe("settings-conflict");
      expect((await repos.appSettings.get())?.value).toEqual(v2);
    });

    test("app history is newest first", async () => {
      await repos.appSettings.insertInitial({ version: 1, value: APP }, historyOf(1, APP));
      const v2: AppSettings = { ...APP, projectsRoot: "/v2" };
      await repos.appSettings.save(
        1,
        { version: 2, value: v2 },
        historyOf(2, v2, ["settings.projectsRoot"]),
      );
      const history = await repos.appSettings.history();
      expect(history.map((h) => h.version)).toEqual([2, 1]);
      expect(history[0]?.settings).toEqual(v2);
      expect(history[0]?.changed).toEqual(["settings.projectsRoot"]);
    });
  });
}
