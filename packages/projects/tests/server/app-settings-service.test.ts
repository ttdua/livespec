import { afterEach, expect, test } from "bun:test";
import { setupServices } from "./test-support.ts";

let current: Awaited<ReturnType<typeof setupServices>> | undefined;
const setup = async (options?: { ensure?: boolean }) => (current = await setupServices(options));
afterEach(() => current?.dispose());

test("defaults on first start", async () => {
  const s = await setup();
  expect(await s.appSettings.get()).toEqual({
    version: 1,
    value: {
      projectsRoot: "/home/u/ls_projects",
      limits: { totalSessions: 8, shapingSessions: 2 },
      reviewerIndependence: false,
      outboxRetentionDays: 30,
    },
  });
});

test("stored settings survive a restart", async () => {
  const s = await setup();
  await s.appSettings.change(1, { projectsRoot: "/data/projects" });
  const again = await s.appSettings.ensure("/home/u");
  expect(again.value.projectsRoot).toBe("/data/projects");
  expect(again.version).toBe(2);
});

test("relative home is refused", async () => {
  const s = await setup({ ensure: false });
  await expect(s.appSettings.ensure("home/u")).rejects.toThrow(
    "invalid home: invalid settings: home: must be an absolute path",
  );
  await expect(s.appSettings.get()).rejects.toThrow("app settings missing");
});

test("relative projects root is refused", async () => {
  const s = await setup();
  const r = await s.appSettings.change(1, { projectsRoot: "rel" });
  expect(!r.ok && r.error.code).toBe("invalid-settings");
});

test("shaping limit above the total is refused", async () => {
  const s = await setup();
  const r = await s.appSettings.change(1, { limits: { shapingSessions: 9 } });
  expect(!r.ok && r.error.code).toBe("invalid-settings");
});

test("limit change stores a new version", async () => {
  const s = await setup();
  const r = await s.appSettings.change(1, { limits: { totalSessions: 12 } });
  expect(r.ok && r.value.version).toBe(2);
  expect((await s.appSettings.history())[0]?.changed).toEqual(["limits.totalSessions"]);
});

test("stale app settings version is refused", async () => {
  const s = await setup();
  await s.appSettings.change(1, { limits: { totalSessions: 12 } });
  const r = await s.appSettings.change(1, { limits: { totalSessions: 14 } });
  expect(!r.ok && r.error.code).toBe("settings-conflict");
});

test("stored change publishes app.settings-changed", async () => {
  const s = await setup();
  await s.appSettings.change(1, { limits: { totalSessions: 12 } });
  expect(s.bus.published).toHaveLength(1);
  expect(s.bus.published[0]).toMatchObject({
    type: "app.settings-changed",
    payload: { version: 2, changed: ["limits.totalSessions"] },
  });
});

test("refused and stale changes publish nothing", async () => {
  const s = await setup();
  await s.appSettings.change(1, { projectsRoot: "rel" });
  await s.appSettings.change(0, { limits: { totalSessions: 12 } });
  expect(s.bus.published).toEqual([]);
});

test("unchanged values publish nothing", async () => {
  const s = await setup();
  const r = await s.appSettings.change(1, { limits: { totalSessions: 8 } });
  expect(r.ok && r.value.version).toBe(1);
  expect(s.bus.published).toEqual([]);
});

test("ensure is traced", async () => {
  const s = await setup();
  expect(s.tracer.spans.map((x) => x.name)).toContain("projects.ensure-app-settings");
});

test("a failing ensure records the error on the span and rethrows it", async () => {
  const s = await setup({ ensure: false });
  await expect(s.appSettings.ensure("home/u")).rejects.toThrow("invalid home");
  expect(s.tracer.spans.map((x) => x.name)).toEqual(["projects.ensure-app-settings"]);
  expect(s.tracer.errors.map((e) => (e instanceof Error ? e.message : String(e)))).toEqual([
    "invalid home: invalid settings: home: must be an absolute path",
  ]);
});

test("changed independence survives ensuring again", async () => {
  const s = await setup();
  await s.appSettings.change(1, { reviewerIndependence: true });
  const again = await s.appSettings.ensure("/home/u");
  expect(again.value.reviewerIndependence).toBe(true);
});

test("non-boolean independence is refused", async () => {
  const s = await setup();
  const r = await s.appSettings.change(1, { reviewerIndependence: "yes" });
  expect(!r.ok && r.error.code).toBe("invalid-settings");
  expect(!r.ok && JSON.stringify(r.error.details)).toContain("settings.reviewerIndependence");
});

test("independence change is versioned and announced", async () => {
  const s = await setup();
  const r = await s.appSettings.change(1, { reviewerIndependence: true });
  expect(r.ok && r.value.version).toBe(2);
  expect((await s.appSettings.history())[0]?.changed).toEqual(["reviewerIndependence"]);
  expect(s.bus.published).toHaveLength(1);
  expect(s.bus.published[0]).toMatchObject({
    type: "app.settings-changed",
    payload: { version: 2, changed: ["reviewerIndependence"] },
  });
});

test("retention change is versioned and announced", async () => {
  const s = await setup();
  const r = await s.appSettings.change(1, { outboxRetentionDays: 7 });
  expect(r.ok && r.value).toEqual({
    version: 2,
    value: expect.objectContaining({ outboxRetentionDays: 7 }),
  });
  expect((await s.appSettings.history())[0]?.changed).toEqual(["outboxRetentionDays"]);
  expect(s.bus.published).toHaveLength(1);
  expect(s.bus.published[0]).toMatchObject({
    type: "app.settings-changed",
    payload: { version: 2, changed: ["outboxRetentionDays"] },
  });
});

test("retention outside the choices is refused", async () => {
  const s = await setup();
  const r = await s.appSettings.change(1, { outboxRetentionDays: 14 });
  expect(!r.ok && r.error.code).toBe("invalid-settings");
  expect(!r.ok && JSON.stringify(r.error.details)).toContain("settings.outboxRetentionDays");
  expect((await s.appSettings.get()).version).toBe(1);
  expect(s.bus.published).toEqual([]);
});

test("unchanged independence publishes nothing", async () => {
  const s = await setup();
  const r = await s.appSettings.change(1, { reviewerIndependence: false });
  expect(r.ok && r.value.version).toBe(1);
  expect(s.bus.published).toEqual([]);
});
