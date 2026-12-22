import { describe, expect, test } from "bun:test";
import { changeAppSettings, defaultAppSettings } from "../../src/domain/app-settings.ts";

const defaults = defaultAppSettings("/home/u");
if (!defaults.ok) throw new Error("fixture");
const current = { version: 1, value: defaults.value };
const now = new Date(7);

describe("defaultAppSettings", () => {
  test("derives defaults from home", () => {
    expect(defaultAppSettings("/home/u")).toEqual({
      ok: true,
      value: {
        projectsRoot: "/home/u/ls_projects",
        limits: { totalSessions: 8, shapingSessions: 2 },
        reviewerIndependence: false,
        outboxRetentionDays: 30,
      },
    });
  });
  test("relative home is an issue at home", () => {
    const r = defaultAppSettings("home/u");
    expect(!r.ok && r.error.details.issues.map((i) => i.path)).toEqual(["home"]);
  });
});

describe("changeAppSettings", () => {
  test("changed limit", () => {
    const r = changeAppSettings(current, 1, { limits: { totalSessions: 12 } }, now);
    if (!r.ok || r.value.kind !== "changed") throw new Error("expected change");
    expect(r.value.next.version).toBe(2);
    expect(r.value.next.value.limits).toEqual({ totalSessions: 12, shapingSessions: 2 });
    expect(r.value.history.changed).toEqual(["limits.totalSessions"]);
    expect(r.value.history.changedAt).toEqual(now);
  });
  test("equal is unchanged", () => {
    const r = changeAppSettings(current, 1, { limits: { totalSessions: 8 } }, now);
    expect(r).toEqual({ ok: true, value: { kind: "unchanged" } });
  });
  test("stale version conflicts", () => {
    const r = changeAppSettings(current, 0, { limits: { totalSessions: 8 } }, now);
    expect(!r.ok && r.error.code).toBe("settings-conflict");
  });
});
