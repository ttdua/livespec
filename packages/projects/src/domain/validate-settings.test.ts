import { describe, expect, test } from "bun:test";
import type { AppSettings } from "./values.ts";
import { validateAppSettingsPatch, validateProjectSettingsPatch } from "./validate-settings.ts";

function projectPaths(patch: unknown): string[] {
  const r = validateProjectSettingsPatch(patch);
  if (r.ok) throw new Error("expected failure");
  expect(r.error.code).toBe("invalid-settings");
  return r.error.details.issues.map((i) => i.path);
}

const current: AppSettings = {
  projectsRoot: "/home/u/ls_projects",
  limits: { totalSessions: 8, shapingSessions: 2 },
};

function appPaths(patch: unknown): string[] {
  const r = validateAppSettingsPatch(patch, current);
  if (r.ok) throw new Error("expected failure");
  expect(r.error.code).toBe("invalid-settings");
  return r.error.details.issues.map((i) => i.path);
}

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
  test("non-object", () => {
    expect(projectPaths("x")).toEqual(["settings"]);
  });
  test("prototype keys are unknown settings, not crashes", () => {
    expect(projectPaths(JSON.parse('{"constructor":1}'))).toEqual(["settings.constructor"]);
    expect(projectPaths(JSON.parse('{"__proto__":1}'))).toEqual(["settings.__proto__"]);
  });
  test("unknown nested model key", () => {
    const orchestratorModel = { agentId: "a", modelId: "m", extra: 1 };
    expect(projectPaths({ orchestratorModel })).toEqual(["settings.orchestratorModel.extra"]);
  });
  test("output is built from validated fields", () => {
    const r = validateProjectSettingsPatch({ orchestratorModel: { agentId: "a", modelId: "m" } });
    expect(r.ok && (r.value as object)).toEqual({
      orchestratorModel: { agentId: "a", modelId: "m" },
    });
  });
  test("both model fields required", () => {
    expect(projectPaths({ orchestratorModel: { modelId: "m" } })).toEqual([
      "settings.orchestratorModel.agentId",
    ]);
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
    expect(appPaths(JSON.parse('{"__proto__":1}'))).toEqual(["settings.__proto__"]);
    expect(appPaths(JSON.parse('{"constructor":1}'))).toEqual(["settings.constructor"]);
    expect(appPaths({ limits: JSON.parse('{"__proto__":1}') })).toEqual([
      "settings.limits.__proto__",
    ]);
    expect(appPaths({ limits: { extra: 1 } })).toEqual(["settings.limits.extra"]);
  });
  test("null limits", () => {
    expect(appPaths({ limits: null })).toEqual(["settings.limits"]);
  });
});
