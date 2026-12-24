import { describe, expect, test } from "bun:test";
import { idOf } from "@livespec/contracts";
import { InMemorySecretSource, ScriptedProbe } from "@livespec/mcp-library/fakes";
import { settingsCounters } from "../../../apps/web/src/lib/features/dev-fixture/server/settings-counters.ts";
import { createMcpLibrary, type McpLibrary } from "@livespec/mcp-library/server";
import { createTestStore } from "@livespec/store/testing";
import { mcpLibraryMigrations } from "@livespec/mcp-library/server";
import { ManualClock, noopLogger, noopTracer } from "@livespec/contracts/fakes";
import type { SkillLibrary } from "@livespec/skills/server";
import type { PacksService } from "@livespec/packs";
import type { ProjectService } from "@livespec/projects";
import type { DeciderList } from "@livespec/decider-system-one/server";
import type { ModelPools } from "@livespec/model-pools/server";

const PROJECT = idOf("project", "p1");

const skillsStub = (): SkillLibrary => {
  const unused = () => {
    throw new Error("unused");
  };
  return {
    importSource: unused,
    updateSource: unused,
    listSources: async () => [],
    listSkills: async () => [],
    listVersions: unused,
    listAllVersions: async () => new Map(),
    projectSkills: async () => [],
    setProjectSkill: unused,
    prepareSession: unused,
    deliveryFor: unused,
  };
};

describe("settingsCounters", () => {
  test("counts each read method of the skill library", async () => {
    const counter = settingsCounters();
    const skills = counter.decorators.skills?.(skillsStub());
    if (skills === undefined) throw new Error("no skills decorator");
    await skills.listSources();
    await skills.listSkills();
    await skills.listSkills();
    await skills.listAllVersions();
    await skills.projectSkills(PROJECT);
    expect(counter.calls("skills.listSkills")).toBe(2);
    expect(counter.calls("skills.listSources")).toBe(1);
    expect(counter.calls("skills.listAllVersions")).toBe(1);
    expect(counter.calls("skills.projectSkills")).toBe(1);
    expect(counter.calls()).toBe(5);
  });

  test("counts the MCP, packs and projects reads, and passes writes through", async () => {
    await using ts = await createTestStore({ modules: [mcpLibraryMigrations] });
    const real: McpLibrary = createMcpLibrary({
      db: ts.db,
      secrets: new InMemorySecretSource({}),
      probe: new ScriptedProbe(),
      projects: { exists: async () => true },
      clock: new ManualClock(new Date(0)),
      logger: noopLogger,
      tracer: noopTracer,
    });
    const counter = settingsCounters();
    const mcp = counter.decorators.mcp?.(real);
    if (mcp === undefined) throw new Error("no mcp decorator");
    await mcp.listServers();
    await mcp.runtimeTools({ projectId: PROJECT, agentId: idOf("agent", "pi") });
    const added = await mcp.addServer({
      name: "notes",
      transport: { kind: "stdio", command: "/usr/local/bin/notes", args: [] },
      variables: [],
    });
    expect(added.ok).toBe(true);
    expect(counter.calls("mcp.listServers")).toBe(1);
    expect(counter.calls("mcp.runtimeTools")).toBe(1);
    expect(counter.calls()).toBe(2);

    const packs = counter.decorators.packs?.({
      list: async () => ({ packs: [], holders: [] }),
    } as unknown as PacksService);
    await packs?.list();
    const projects = counter.decorators.projects?.({
      list: async () => [],
    } as unknown as ProjectService);
    await projects?.list();
    expect(counter.calls("packs.list")).toBe(1);
    expect(counter.calls("projects.list")).toBe(1);
  });

  test("counts the pool and decider reads", async () => {
    const counter = settingsCounters();
    const pools = counter.decorators.pools?.({
      listAgents: async () => [],
      listModels: async () => [],
      eligibleModels: async () => [],
      listProviders: async () => [],
    } as unknown as ModelPools);
    const deciders = counter.decorators.deciders?.({
      listDeciders: async () => ({ entries: [], strategy: "ordered" }),
    } as unknown as DeciderList);
    await pools?.listAgents();
    await pools?.listModels();
    await pools?.eligibleModels({ role: "main", frontierAllowed: true });
    await pools?.listProviders();
    expect(await deciders?.listDeciders()).toEqual({ entries: [], strategy: "ordered" });
    for (const key of [
      "pools.listAgents",
      "pools.listModels",
      "pools.eligibleModels",
      "pools.listProviders",
      "deciders.listDeciders",
    ]) {
      expect(counter.calls(key)).toBe(1);
    }
    expect(counter.calls()).toBe(5);
  });

  test("reset zeroes every count", async () => {
    const counter = settingsCounters();
    const skills = counter.decorators.skills?.(skillsStub());
    await skills?.listSkills();
    expect(counter.calls()).toBe(1);
    counter.reset();
    expect(counter.calls()).toBe(0);
    expect(counter.calls("skills.listSkills")).toBe(0);
  });
});
