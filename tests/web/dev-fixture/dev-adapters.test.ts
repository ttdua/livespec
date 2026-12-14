import { describe, expect, test } from "bun:test";
import { join } from "node:path";
import { tmpdir } from "node:os";
import {
  devFixtureAdapters,
  fixtureFolders,
} from "../../../apps/web/src/lib/features/dev-fixture/server/handles.ts";

describe("dev adapters", () => {
  test("the dev shape carries the settings fixtures", () => {
    const a = devFixtureAdapters({ LIVESPEC_DATA_DIR: "/data" });
    expect(a.holderSources).toHaveLength(1);
    expect(a.mcpLibrary?.secrets).toBeDefined();
    expect(a.mcpLibrary?.probe).toBeDefined();
    expect(a.skillFolderRoots).toEqual([join("/data", "fixture-skills")]);
    expect(a.specInit).toBeDefined();
    expect(Object.keys(a.decorateSettingsServices ?? {}).toSorted()).toEqual([
      "mcp",
      "packs",
      "projects",
      "skills",
    ]);
  });

  test("a bare dev server keeps the fixture folder in the tmp dir", () => {
    expect(devFixtureAdapters({}).skillFolderRoots).toEqual([
      join(tmpdir(), "livespec-dev-fixture", "fixture-skills"),
    ]);
  });

  test("the fixture commands read the folders chosen at composition", () => {
    devFixtureAdapters({ LIVESPEC_DATA_DIR: "/data2" });
    expect(fixtureFolders().pair).toBe(join("/data2", "fixture-skills", "pair"));
  });
});
