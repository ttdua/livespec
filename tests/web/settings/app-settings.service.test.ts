import { expect, test } from "bun:test";
import { domainError } from "@livespec/contracts";
import { appSettingsFormError } from "../../../apps/web/src/lib/features/settings/server/app-settings.service.ts";
import { invalidFromDomain } from "../../../apps/web/src/lib/server/remote/domain-error.ts";

const invalidSettings = (paths: string[]) =>
  domainError("invalid-settings", "invalid settings", {
    issues: paths.map((path) => ({ path, message: "bad" })),
  });

const pathsOf = (error: ReturnType<typeof appSettingsFormError>): unknown[] => {
  const issues = error.details?.["issues"];
  return Array.isArray(issues) ? issues.map((i: { path: string }) => i.path) : [];
};

test("settings.* issue paths become the flat form field names", () => {
  const rekeyed = appSettingsFormError(
    invalidSettings(["settings.limits.shapingSessions", "settings.projectsRoot"]),
  );
  expect(pathsOf(rekeyed)).toEqual(["shapingSessions", "projectsRoot"]);
  expect(rekeyed.details?.["issues"]).toEqual([
    { path: "shapingSessions", message: "bad" },
    { path: "projectsRoot", message: "bad" },
  ]);
});

test("totalSessions keeps its name; errors without issues pass through", () => {
  expect(pathsOf(appSettingsFormError(invalidSettings(["settings.limits.totalSessions"])))).toEqual(
    ["totalSessions"],
  );
  const conflict = domainError("settings-conflict", "changed");
  expect(appSettingsFormError(conflict)).toBe(conflict);
});

test("settings-conflict reaches the form with the fixed copy", () => {
  const conflict = appSettingsFormError(domainError("settings-conflict", "changed"));
  expect(() => invalidFromDomain(conflict)).toThrow();
  try {
    invalidFromDomain(conflict);
  } catch (error) {
    expect(JSON.stringify(error)).toContain(
      "Settings changed since they were loaded. Reload and try again.",
    );
  }
});
