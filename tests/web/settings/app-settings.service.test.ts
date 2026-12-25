import { afterEach, expect, test } from "bun:test";
import { domainError } from "@livespec/contracts";
import {
  InMemoryEventBus,
  ManualClock,
  SequentialIdGenerator,
  noopLogger,
  noopTracer,
} from "@livespec/contracts/fakes";
import {
  createAppSettingsService,
  projectsMigrations,
  sqliteRepositories,
  type ProjectsTables,
} from "@livespec/projects";
import type { OutboxTables } from "@livespec/store";
import { createTestStore } from "@livespec/store/testing";
import {
  appSettingsFormError,
  changeReviewerIndependence,
} from "../../../apps/web/src/lib/features/settings/server/app-settings.service.ts";
import { invalidFromDomain } from "../../../apps/web/src/lib/server/remote/domain-error.ts";

const invalidSettings = (paths: string[]) =>
  domainError("invalid-settings", "invalid settings", {
    issues: paths.map((path) => ({ path, message: "bad" })),
  });

const pathsOf = (error: ReturnType<typeof appSettingsFormError>): unknown[] => {
  const issues = error.details?.["issues"];
  return Array.isArray(issues) ? issues.map((i: { path: string }) => i.path) : [];
};

/** What a refused form answers with, as JSON. */
function formAnswer(refuse: () => never): string {
  try {
    return refuse();
  } catch (error) {
    return JSON.stringify(error);
  }
}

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

const disposers: (() => Promise<void>)[] = [];
afterEach(async () => {
  for (const dispose of disposers.splice(0)) await dispose();
});

async function settingsService() {
  const store = await createTestStore<OutboxTables & ProjectsTables>({
    modules: [projectsMigrations],
  });
  disposers.push(() => store.dispose());
  const settings = createAppSettingsService({
    db: store.db,
    repos: sqliteRepositories,
    clock: new ManualClock(new Date(0)),
    ids: new SequentialIdGenerator(),
    bus: new InMemoryEventBus(),
    logger: noopLogger,
    tracer: noopTracer,
  });
  await settings.ensure("/home/u/ls_projects");
  return settings;
}

test("switching reviewer independence changes only that field, twice in a row", async () => {
  const settings = await settingsService();
  const before = await settings.get();

  const on = await changeReviewerIndependence(settings, {
    expectedVersion: before.version,
    reviewerIndependence: true,
  });
  expect(on.ok && on.value.value).toEqual({ ...before.value, reviewerIndependence: true });

  const off = await changeReviewerIndependence(settings, {
    expectedVersion: (await settings.get()).version,
    reviewerIndependence: false,
  });
  expect(off.ok && off.value.value).toEqual({ ...before.value, reviewerIndependence: false });
});

test("reviewer independence shown with an older version is refused and not stored", async () => {
  const settings = await settingsService();
  const shown = (await settings.get()).version;
  await settings.change(shown, { limits: { totalSessions: 7 } });

  const stale = await changeReviewerIndependence(settings, {
    expectedVersion: shown,
    reviewerIndependence: true,
  });

  if (stale.ok) throw new Error("the stale change was stored");
  const refusal = stale.error;
  expect(refusal.code).toBe("settings-conflict");
  expect(formAnswer(() => invalidFromDomain(refusal))).toContain(
    "Settings changed since they were loaded. Reload and try again.",
  );
  expect((await settings.get()).value.reviewerIndependence).toBe(false);
});
