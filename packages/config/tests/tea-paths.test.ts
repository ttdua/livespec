import { describe, expect, test } from "bun:test";
import { resolveTeaConfigPaths } from "../src/tea-paths.ts";

const base = {
  teaConfig: undefined,
  dataDir: "/d",
  env: {},
  platform: "linux",
  home: "/h",
} as const;

describe("resolveTeaConfigPaths", () => {
  test("Linux without XDG_CONFIG_HOME uses ~/.config", () => {
    expect(resolveTeaConfigPaths(base)).toEqual(["/h/.config/tea/config.yml", "/h/.tea/tea.yml"]);
  });

  test("XDG_CONFIG_HOME replaces ~/.config", () => {
    expect(resolveTeaConfigPaths({ ...base, env: { XDG_CONFIG_HOME: "/x" } })).toEqual([
      "/x/tea/config.yml",
      "/h/.tea/tea.yml",
    ]);
  });

  test("empty XDG_CONFIG_HOME is treated as unset", () => {
    expect(resolveTeaConfigPaths({ ...base, env: { XDG_CONFIG_HOME: "" } })).toEqual([
      "/h/.config/tea/config.yml",
      "/h/.tea/tea.yml",
    ]);
  });

  test("darwin uses Application Support", () => {
    expect(resolveTeaConfigPaths({ ...base, platform: "darwin" })).toEqual([
      "/h/Library/Application Support/tea/config.yml",
      "/h/.tea/tea.yml",
    ]);
  });

  test("a configured path is used alone", () => {
    expect(resolveTeaConfigPaths({ ...base, teaConfig: "/etc/tea.yml" })).toEqual(["/etc/tea.yml"]);
  });

  test("a relative configured path resolves against the data dir", () => {
    expect(resolveTeaConfigPaths({ ...base, teaConfig: "tea.yml" })).toEqual(["/d/tea.yml"]);
  });
});
