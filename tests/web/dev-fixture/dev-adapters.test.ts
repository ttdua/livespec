import { describe, expect, test } from "bun:test";
import { join } from "node:path";
import { domainError, idOf } from "@livespec/contracts";
import { tmpdir } from "node:os";
import {
  devFixtureAdapters,
  fixtureFolders,
  fixtureHandles,
} from "../../../apps/web/src/lib/features/dev-fixture/server/handles.ts";

describe("dev adapters", () => {
  test("with the fixture flag the dev shape carries the settings fixtures", () => {
    const a = devFixtureAdapters({ LIVESPEC_DATA_DIR: "/data", LIVESPEC_DEV_FIXTURE: "1" });
    expect(a.holderSources).toHaveLength(1);
    expect(a.mcpLibrary?.secrets).toBeDefined();
    expect(a.mcpLibrary?.probe).toBeDefined();
    expect(a.skillFolderRoots).toEqual([join("/data", "fixture-skills")]);
    expect(a.specInit).toBeDefined();
    expect(Object.keys(a.decorateSettingsServices ?? {}).toSorted()).toEqual([
      "deciders",
      "failedEffects",
      "mcp",
      "packs",
      "pools",
      "projects",
      "skills",
    ]);
    expect(a.agentProbe).toBeDefined();
    expect(a.providerCatalog).toBeDefined();
  });

  test("without the fixture flag no settings fixture replaces a real adapter", () => {
    const a = devFixtureAdapters({ LIVESPEC_DATA_DIR: "/data" });
    expect(a.holderSources).toBeUndefined();
    expect(a.mcpLibrary).toBeUndefined();
    expect(a.skillFolderRoots).toBeUndefined();
    expect(a.specInit).toBeUndefined();
    expect(a.decorateSettingsServices).toBeUndefined();
  });

  test("Built executable has no scripted probe", () => {
    const a = devFixtureAdapters({ LIVESPEC_DATA_DIR: "/data" });
    expect(a.agentProbe).toBeUndefined();
    expect(a.providerCatalog).toBeUndefined();
  });

  test("a flagged dev server without a data dir keeps the fixture folder in the tmp dir", () => {
    expect(devFixtureAdapters({ LIVESPEC_DEV_FIXTURE: "1" }).skillFolderRoots).toEqual([
      join(tmpdir(), "livespec-dev-fixture", "fixture-skills"),
    ]);
  });

  test("the fixture commands read the folders chosen at composition", () => {
    devFixtureAdapters({ LIVESPEC_DATA_DIR: "/data2" });
    expect(fixtureFolders().pair).toBe(join("/data2", "fixture-skills", "pair"));
  });
});

describe("dev adapters, board seams", () => {
  test("board fakes only with LIVESPEC_DEV_FIXTURE=1", () => {
    const on = devFixtureAdapters({ LIVESPEC_DATA_DIR: "/data", LIVESPEC_DEV_FIXTURE: "1" });
    expect(on.mainSessions).toBeDefined();
    expect(on.statusSignals).toHaveLength(1);
    expect(on.shapingSignals).toBeDefined();
    expect(on.gateStatus).toBeDefined();
    expect(on.gateConditions).toBeDefined();
    expect(on.decoratePlanApprovals).toBeDefined();
    expect(on.decorateBoardService).toBeDefined();
    const off = devFixtureAdapters({ LIVESPEC_DATA_DIR: "/data" });
    expect(off.mainSessions).toBeUndefined();
    expect(off.statusSignals).toBeUndefined();
    expect(off.shapingSignals).toBeUndefined();
    expect(off.gateStatus).toBeUndefined();
    expect(off.gateConditions).toBeUndefined();
    expect(off.decoratePlanApprovals).toBeUndefined();
    expect(off.decorateBoardService).toBeUndefined();
  });
});

describe("dev adapters, plan approvals", () => {
  test("accepts any plan except of a seeded change", async () => {
    const { decoratePlanApprovals } = devFixtureAdapters({
      LIVESPEC_DATA_DIR: "/data",
      LIVESPEC_DEV_FIXTURE: "1",
    });
    const asked: string[] = [];
    const approvals = decoratePlanApprovals?.({
      prepare: async ({ changeId }) => {
        asked.push(changeId);
        return { refusal: domainError("plan-not-ready", "real") };
      },
    });
    const query = (id: string) => ({
      projectId: idOf("project", "p"),
      changeId: idOf("change", id),
      phaseId: "plan",
      iteration: 1,
      edits: undefined,
    });
    const { plans } = fixtureHandles();
    plans.add(idOf("change", "seeded"));
    try {
      expect(await approvals?.prepare(query("bare"))).toMatchObject({ changes: [] });
      expect(await approvals?.prepare(query("seeded"))).toHaveProperty("refusal");
      expect(asked).toEqual(["seeded"]);
    } finally {
      plans.clear();
    }
  });
});

describe("dev adapters, live dialog kind", () => {
  test("fixture-live reads its version without loading and follows the fixture edits", async () => {
    const live = devFixtureAdapters({}).dialogItemSources.get("fixture-live");
    const { source } = fixtureHandles();
    source.reset();
    let changes = 0;
    const off = live?.watch("a", () => changes++);

    expect(await live?.version?.("a")).toBe("0");
    source.bump("a");
    expect(await live?.version?.("a")).toBe("1");
    expect(source.loads()).toBe(0);
    expect(changes).toBe(1);
    expect(await live?.load("a")).toMatchObject({
      ref: { kind: "fixture-live", id: "a" },
      version: "1",
      body: { value: "1" },
    });

    source.remove("a");
    expect(await live?.version?.("a")).toBeNull();
    expect(await live?.load("a")).toBeNull();
    off?.();
    source.reset();
  });
});
