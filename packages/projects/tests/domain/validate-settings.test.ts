import { describe, expect, test } from "bun:test";
import type { AppSettings } from "../../src/domain/values.ts";
import {
  validateAppSettings,
  validateAppSettingsPatch,
  validateProjectSettings,
  validateProjectSettingsPatch,
} from "../../src/domain/validate-settings.ts";

function projectPaths(patch: unknown): string[] {
  const r = validateProjectSettingsPatch(patch);
  if (r.ok) throw new Error("expected failure");
  expect(r.error.code).toBe("invalid-settings");
  return r.error.details.issues.map((i) => i.path);
}

const current: AppSettings = {
  projectsRoot: "/home/u/ls_projects",
  limits: { totalSessions: 8, shapingSessions: 2 },
  reviewerIndependence: false,
  outboxRetentionDays: 30,
};

function appPaths(patch: unknown): string[] {
  const r = validateAppSettingsPatch(patch, current);
  if (r.ok) throw new Error("expected failure");
  expect(r.error.code).toBe("invalid-settings");
  return r.error.details.issues.map((i) => i.path);
}

const parseJson = (text: string): unknown => JSON.parse(text);

describe("validateProjectSettingsPatch", () => {
  test("valid patch is returned", () => {
    const r = validateProjectSettingsPatch({ mode: "premium", frontier: true });
    expect(r.ok && r.value).toEqual({ mode: "premium", frontier: true });
  });
  test("bad enum values", () => {
    const p = projectPaths({ planGate: "sometimes", mode: "turbo" });
    expect(p).toContain("settings.planGate");
    expect(p).toContain("settings.mode");
  });
  test("unknown key", () => {
    expect(projectPaths({ colour: "red" })).toEqual(["settings.colour"]);
  });
  test("wrong type", () => {
    expect(projectPaths({ frontier: "yes" })).toEqual(["settings.frontier"]);
  });
  test("emptyTier is one of its choices", () => {
    expect(projectPaths({ emptyTier: "none" })).toEqual(["settings.emptyTier"]);
    const r = validateProjectSettingsPatch({ emptyTier: "down" });
    expect(r.ok && r.value).toEqual({ emptyTier: "down" });
  });
  test("the replaced allowTierDown is refused by name", () => {
    expect(projectPaths({ allowTierDown: true })).toEqual(["settings.allowTierDown"]);
    expect(projectPaths({ allowTierDown: "yes" })).toEqual(["settings.allowTierDown"]);
  });
  test("non-object", () => {
    expect(projectPaths("x")).toEqual(["settings"]);
  });
  test("prototype keys are unknown settings, not crashes", () => {
    expect(projectPaths(parseJson('{"constructor":1}'))).toEqual(["settings.constructor"]);
    expect(projectPaths(parseJson('{"__proto__":1}'))).toEqual(["settings.__proto__"]);
  });
  test("unknown nested model key", () => {
    const orchestratorModel = { agentId: "a", modelId: "m", extra: 1 };
    expect(projectPaths({ orchestratorModel })).toEqual(["settings.orchestratorModel.extra"]);
  });
  test("output is built from validated fields", () => {
    const r = validateProjectSettingsPatch({ orchestratorModel: { agentId: "a", modelId: "m" } });
    if (!r.ok) throw new Error("expected success");
    expect<unknown>(r.value).toEqual({ orchestratorModel: { agentId: "a", modelId: "m" } });
  });
  test("both model fields required", () => {
    expect(projectPaths({ orchestratorModel: { modelId: "m" } })).toEqual([
      "settings.orchestratorModel.agentId",
    ]);
  });
});

describe("writableFolders", () => {
  const folderPaths = (writableFolders: unknown) => projectPaths({ writableFolders });

  test("Folders are saved", () => {
    const writableFolders = ["node_modules/.cache", "apps/web/gen"];
    const r = validateProjectSettingsPatch({ writableFolders });
    expect(r.ok && r.value).toEqual({ writableFolders });
  });
  test("Unsafe folders are refused", () => {
    expect(folderPaths(["/etc", "../x", "a//b", ".Git/hooks", "ok", "ok"])).toEqual(
      [0, 1, 2, 3, 5].map((i) => `settings.writableFolders.${i}`),
    );
  });
  test.each([
    ["an empty entry", ""],
    ["a non-string entry", 1],
    ["a backslash", "a\\b"],
    ["a control character", "a\u0001b"],
    ["a trailing slash", "a/"],
    ["a dot segment", "."],
  ])("%s is refused", (_name, entry) => {
    expect(folderPaths([entry])).toEqual(["settings.writableFolders.0"]);
  });
  test("a value that is no array is refused", () => {
    expect(folderPaths("gen")).toEqual(["settings.writableFolders"]);
  });
  test("50 entries pass and 51 are refused", () => {
    const folders = Array.from({ length: 51 }, (_, i) => `f${i}`);
    expect(validateProjectSettingsPatch({ writableFolders: folders.slice(1) }).ok).toBe(true);
    expect(folderPaths(folders)).toEqual(["settings.writableFolders"]);
  });
});

describe("validateAppSettingsPatch", () => {
  test("valid patch", () => {
    const r = validateAppSettingsPatch({ limits: { totalSessions: 12 } }, current);
    expect(r.ok && r.value).toEqual({ limits: { totalSessions: 12 } });
  });
  test("zero total", () => {
    expect(appPaths({ limits: { totalSessions: 0 } })).toEqual(["settings.limits.totalSessions"]);
  });
  test("relative root", () => {
    expect(appPaths({ projectsRoot: "projects" })).toEqual(["settings.projectsRoot"]);
  });
  test("shaping above total", () => {
    expect(appPaths({ limits: { shapingSessions: 9 } })).toEqual([
      "settings.limits.shapingSessions",
    ]);
  });
  test("lowering total below current shaping", () => {
    expect(appPaths({ limits: { totalSessions: 1 } })).toEqual(["settings.limits.shapingSessions"]);
  });
  test("prototype keys and unknown limits keys", () => {
    expect(appPaths(parseJson('{"__proto__":1}'))).toEqual(["settings.__proto__"]);
    expect(appPaths(parseJson('{"constructor":1}'))).toEqual(["settings.constructor"]);
    expect(appPaths({ limits: parseJson('{"__proto__":1}') })).toEqual([
      "settings.limits.__proto__",
    ]);
    expect(appPaths({ limits: { extra: 1 } })).toEqual(["settings.limits.extra"]);
  });
  test("null limits", () => {
    expect(appPaths({ limits: null })).toEqual(["settings.limits"]);
  });
  test("retention outside the choices is refused", () => {
    const r = validateAppSettingsPatch({ outboxRetentionDays: 14 }, current);
    expect(!r.ok && r.error.details.issues).toEqual([
      { path: "settings.outboxRetentionDays", message: "must be 1, 7 or 30" },
    ]);
  });
  test("a fractional retention is refused", () => {
    const r = validateAppSettingsPatch({ outboxRetentionDays: 7.5 }, current);
    expect(!r.ok && r.error.details.issues).toEqual([
      { path: "settings.outboxRetentionDays", message: "must be 1, 7 or 30" },
    ]);
  });
  test("retention accepts each choice", () => {
    for (const days of [1, 7, 30] as const) {
      const r = validateAppSettingsPatch({ outboxRetentionDays: days }, current);
      expect(r.ok && r.value).toEqual({ outboxRetentionDays: days });
    }
  });
});

describe("validateProjectSettings", () => {
  const full = {
    connection: "main",
    orchestratorModel: { agentId: "claude", modelId: "opus" },
    mode: "budget",
    frontier: true,
    emptyTier: "down",
    planGate: "on-escalation",
    dependencyBlock: "build",
    specConcurrency: "detect",
    workflowPack: "superpowers",
    writableFolders: ["gen"],
  };
  const paths = (v: unknown): string[] => {
    const r = validateProjectSettings(v);
    if (r.ok) throw new Error("expected failure");
    return r.error.details.issues.map((i) => i.path);
  };
  test("complete value is returned", () => {
    const r = validateProjectSettings(full);
    if (!r.ok) throw new Error("expected success");
    expect<unknown>(r.value).toEqual(full);
  });
  test("missing key is required", () => {
    const { workflowPack: _omit, ...partial } = full;
    const r = validateProjectSettings(partial);
    expect(!r.ok && r.error.details.issues).toEqual([
      { path: "settings.workflowPack", message: "required" },
    ]);
  });
  test("bad value and unknown key are reported", () => {
    expect(paths({ ...full, mode: "turbo", colour: "red" })).toEqual([
      "settings.mode",
      "settings.colour",
    ]);
  });
  test("non-object", () => {
    expect(paths(null)).toEqual(["settings"]);
  });
  const { emptyTier: _omitTier, ...older } = full;
  const read = (v: unknown) => {
    const r = validateProjectSettings(v);
    if (!r.ok) throw new Error("expected success");
    return r.value;
  };
  test.each([
    [{ ...older, allowTierDown: true }, "down" as const],
    [{ ...older, allowTierDown: false }, "up" as const],
    [older, "up" as const],
  ])("an older value reads its direction: %#", (value, expected) => {
    expect(read(value).emptyTier).toBe(expected);
    expect(read(value)).not.toHaveProperty("allowTierDown");
  });
  test("a corrupt older value is refused", () => {
    expect(paths({ ...older, allowTierDown: "yes" })).toEqual(["settings.allowTierDown"]);
  });
  test("Settings from before the field", () => {
    const { writableFolders: _omit, ...legacy } = full;
    const r = validateProjectSettings(legacy);
    expect(r.ok && r.value.writableFolders).toEqual([]);
  });
  test("stored folders are read in order", () => {
    const r = validateProjectSettings({ ...full, writableFolders: ["b", "a"] });
    expect(r.ok && r.value.writableFolders).toEqual(["b", "a"]);
  });
  test("both settings together are refused", () => {
    expect(paths({ ...full, allowTierDown: true })).toEqual(["settings.allowTierDown"]);
  });
  test("a missing key is still required", () => {
    const { workflowPack: _omit, ...partial } = full;
    expect(paths(partial)).toEqual(["settings.workflowPack"]);
  });
});

describe("validateAppSettings", () => {
  const full: AppSettings = {
    projectsRoot: "/data",
    limits: { totalSessions: 8, shapingSessions: 2 },
    reviewerIndependence: false,
    outboxRetentionDays: 30,
  };
  const paths = (v: unknown): string[] => {
    const r = validateAppSettings(v);
    if (r.ok) throw new Error("expected failure");
    return r.error.details.issues.map((i) => i.path);
  };
  test("complete value is returned", () => {
    const r = validateAppSettings(full);
    expect(r.ok && r.value).toEqual(full);
  });
  test("missing keys are required", () => {
    expect(paths({})).toEqual(["settings.projectsRoot", "settings.limits"]);
    expect(paths({ projectsRoot: "/d", limits: { totalSessions: 8 } })).toEqual([
      "settings.limits.shapingSessions",
    ]);
  });
  test("shaping above total and relative root", () => {
    expect(
      paths({ projectsRoot: "rel", limits: { totalSessions: 2, shapingSessions: 5 } }),
    ).toEqual(["settings.projectsRoot", "settings.limits.shapingSessions"]);
  });
  test("non-object", () => {
    expect(paths("x")).toEqual(["settings"]);
  });
  test("a value without outboxRetentionDays reads it as 30", () => {
    const { outboxRetentionDays: _omit, ...legacy } = full;
    const r = validateAppSettings(legacy);
    expect(r.ok && r.value.outboxRetentionDays).toBe(30);
  });
  test("a stored retention outside the choices is refused", () => {
    expect(paths({ ...full, outboxRetentionDays: 14 })).toEqual(["settings.outboxRetentionDays"]);
  });
});

describe("validateAppSettings unknown keys", () => {
  test("an unknown top-level key is reported", () => {
    const r = validateAppSettings({
      projectsRoot: "/d",
      limits: { totalSessions: 8, shapingSessions: 2 },
      extra: 1,
    });
    expect(!r.ok && r.error.details.issues).toEqual([
      { path: "settings.extra", message: "unknown setting" },
    ]);
  });
});
