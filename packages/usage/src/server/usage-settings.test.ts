import { afterAll, expect, test } from "bun:test";
import { setupUsage } from "../testing.ts";

const beds: Awaited<ReturnType<typeof setupUsage>>[] = [];
afterAll(() => Promise.all(beds.map((b) => b.dispose())));
const bed = async () => {
  const b = await setupUsage();
  beds.push(b);
  return b;
};

test("default retention is 92 days at version 1", async () => {
  const { settings } = await bed();
  expect(await settings.get()).toEqual({ version: 1, value: { retentionDays: 92 } });
});

test("update bumps the version", async () => {
  const { settings } = await bed();
  const r = await settings.update(1, { retentionDays: 30 });
  expect(r).toEqual({ ok: true, value: { version: 2, value: { retentionDays: 30 } } });
});

test("a stale update is a settings-conflict", async () => {
  const { settings } = await bed();
  await settings.update(1, { retentionDays: 30 });
  const r = await settings.update(1, { retentionDays: 40 });
  expect(!r.ok && r.error.code).toBe("settings-conflict");
  expect((await settings.get()).value.retentionDays).toBe(30);
});

test("out-of-range retention is invalid-settings and keeps the version", async () => {
  const { settings } = await bed();
  const r = await settings.update(1, { retentionDays: 0 });
  expect(!r.ok && r.error.code).toBe("invalid-settings");
  expect((await settings.get()).version).toBe(1);
});

test("a retention change is announced; same value or refusal publishes nothing", async () => {
  const { settings, bus } = await bed();
  await settings.update(1, { retentionDays: 30 });
  expect(bus.published.map((e) => [e.type, e.payload])).toEqual([
    ["usage.settings-changed", { changed: ["retentionDays"] }],
  ]);
  await settings.update(2, { retentionDays: 30 });
  expect((await settings.get()).version).toBe(3);
  await settings.update(1, { retentionDays: 50 });
  await settings.update(3, { retentionDays: 0 });
  expect(bus.published).toHaveLength(1);
});

test("refused retention names its field", async () => {
  const { settings } = await bed();
  const r = await settings.update(1, { retentionDays: 0 });
  const issues = !r.ok ? (r.error.details as { issues: { path: string }[] }).issues : [];
  expect(issues.map((i) => i.path)).toEqual(["retentionDays"]);
});
